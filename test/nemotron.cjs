#!/usr/bin/env node
const { execFileSync, spawnSync } = require("node:child_process")
const { mkdirSync, readFileSync, rmSync, writeFileSync } = require("node:fs")
const { join } = require("node:path")
const { tmpdir } = require("node:os")
const ts = require("typescript")

const root = join(__dirname, "..")
const home = join(tmpdir(), `nemotron-test-${process.pid}`)
const modelDir =
  process.platform === "darwin"
    ? join(home, "Library", "Application Support", "opencode-voice-dictation", "nemotron")
    : join(home, ".local", "share", "opencode-voice-dictation", "nemotron")
const modelFile = join(modelDir, "nemotron-3.5-asr-streaming-0.6b-Q5_K_M.gguf")

mkdirSync(modelDir, { recursive: true })
writeFileSync(modelFile, "fake model")
process.env.HOME = home

const fakeModel = {
  backend: "fake-vulkan",
  capabilities: { languages: ["en-US", "es-ES", "pt-BR", "ru-RU", "zh-CN", "fr-FR"] },
  async transcribe(_pcm, options) {
    return { text: "texto de prueba", language: options.language ?? "" }
  },
  createSession() {
    return {
      async stream() {
        return {
          async feed() {
            return { isFinal: false }
          },
          async finalize() {
            return { isFinal: true }
          },
          get text() {
            return { committed: "texto", tentative: " parcial", full: "texto parcial" }
          },
          reset() {},
        }
      },
      dispose() {},
    }
  },
  dispose() {},
}

function loadTs(file, requireFn) {
  const source = readFileSync(file, "utf8")
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText
  const module = { exports: {} }
  new Function("exports", "module", "require", output)(module.exports, module, requireFn)
  return module.exports
}

class WorkerExit extends Error {}

const worker = { loads: [], runs: [], crashOn: "" }

class FakeWorker {
  async load(file, backend) {
    worker.loads.push({ file, backend })
    return { backend: `fake-${backend}`, languages: ["en", "es"] }
  }
  async transcribe(pcm, language, style) {
    worker.runs.push({ samples: pcm.length, language, style })
    if (worker.loads.at(-1).backend === worker.crashOn) throw new WorkerExit("SIGSEGV")
    return { text: " Hello,\n world. ", language: "" }
  }
  stop() {}
}

const mocks = {
  "./client.js": { TranscribeWorker: FakeWorker, WorkerExit },
  "transcribe-cpp": {
    TranscribeModel: {
      async load() {
        return fakeModel
      },
    },
  },
  "../whispercpp/server.js": {
    detectFfmpeg: async () => ({ available: true, path: "ffmpeg", version: "test", error: "" }),
  },
}

// The language catalog has no imports of its own, so it loads as TypeScript.
mocks["../languages.js"] = loadTs(join(root, "src", "languages.ts"), (name) => require(name))
mocks["../wav.js"] = loadTs(join(root, "src", "wav.ts"), (name) => require(name))

const { NemotronEngine, listNemotronModels, resolveNemotronLanguage } = loadTs(
  join(root, "src", "nemotron", "server.ts"),
  (name) => {
    if (name in mocks) return mocks[name]
    return require(name)
  },
)

let failures = 0

async function test(name, fn) {
  try {
    await fn()
    console.log(`ok - ${name}`)
  } catch (error) {
    console.error(`FAIL - ${name}: ${error.message}`)
    failures++
  }
}

async function run() {
  await test("Nemotron status finds the installed GGUF", async () => {
    const engine = new NemotronEngine()
    const status = await engine.status("q5_k_m")
    if (!status.installed) throw new Error("model not installed")
    if (!status.runtime) throw new Error("runtime not available")
    if (!status.model.endsWith("Q5_K_M.gguf")) throw new Error(status.model)
    const models = listNemotronModels()
    const q5 = models.find((entry) => entry.model === "q5_k_m")
    if (!q5?.installed) throw new Error("model list missing q5")
    if (q5.size <= 0) throw new Error("model size missing")
    engine.dispose()
  })

  await test("Nemotron streaming returns committed and tentative text", async () => {
    const engine = new NemotronEngine()
    const id = await engine.start({ language: "es", model: "q5_k_m" })
    const pcm = Buffer.alloc(4 * 160).toString("base64")
    const update = await engine.feed(id, pcm)
    if (update.committed !== "texto") throw new Error(update.committed)
    if (update.tentative !== " parcial") throw new Error(update.tentative)
    const final = await engine.stop(id)
    if (final.text !== "texto parcial") throw new Error(final.text)
    engine.dispose()
  })

  await test("Nemotron resolves base codes to locales from the model", () => {
    const supported = ["en-US", "es-ES", "ru-RU", "zh-CN", "fr-FR"]
    if (resolveNemotronLanguage("ru", supported) !== "ru-RU") throw new Error("ru")
    if (resolveNemotronLanguage("zh", supported) !== "zh-CN") throw new Error("zh")
    if (resolveNemotronLanguage("fr-FR", supported) !== "fr-FR") throw new Error("exact")
    if (resolveNemotronLanguage("auto", supported) !== undefined) throw new Error("auto must omit the hint")
    if (resolveNemotronLanguage("", supported) !== undefined) throw new Error("empty must omit the hint")

    let failed = false
    try {
      resolveNemotronLanguage("de", supported)
    } catch {
      failed = true
    }
    if (!failed) throw new Error("unsupported language must throw")
  })

  const wav = (seconds) => {
    const file = join(home, "tone.wav")
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `sine=duration=${seconds}`, file])
    return readFileSync(file).toString("base64")
  }
  const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0

  if (hasFfmpeg) {
    await test("Cohere transcribes in clean style on one line", async () => {
      writeFileSync(join(modelDir, "cohere-transcribe-2.0-nano-Q8_0.gguf"), "fake model")
      const engine = new NemotronEngine()
      const result = await engine.transcribe({ audio: wav(1), mime: "audio/wav", language: "en", model: "cohere-nano" })
      if (result.text !== "Hello, world.") throw new Error(JSON.stringify(result.text))
      const run = worker.runs.at(-1)
      if (run.style !== "clean" || run.language !== "en") throw new Error(JSON.stringify(run))
    })

    await test("a crash on the GPU retries the same audio on the CPU", async () => {
      worker.crashOn = "auto"
      const engine = new NemotronEngine()
      const result = await engine.transcribe({ audio: wav(1), mime: "audio/wav", language: "auto", model: "cohere-nano" })
      worker.crashOn = ""
      if (result.text !== "Hello, world.") throw new Error(result.text)
      if (worker.loads.at(-1).backend !== "cpu") throw new Error("no CPU retry")
    })

    await test("an accidental click returns no text", async () => {
      const runs = worker.runs.length
      const engine = new NemotronEngine()
      const result = await engine.transcribe({ audio: wav(0.1), mime: "audio/wav", language: "auto", model: "cohere-nano" })
      if (result.text !== "" || worker.runs.length !== runs) throw new Error("the model ran")
    })
  }

  await test("a missing model is reported before starting the worker", async () => {
    const loads = worker.loads.length
    const result = await new NemotronEngine().warm("q8_0")
    if (result.ok || !/not installed/.test(result.error)) throw new Error(JSON.stringify(result))
    if (worker.loads.length !== loads) throw new Error("worker started")
  })

  rmSync(home, { recursive: true, force: true })
  if (failures > 0) process.exit(1)
}

run()
