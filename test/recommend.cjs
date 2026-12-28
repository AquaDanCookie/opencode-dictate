#!/usr/bin/env node
const assert = require("node:assert/strict")
const { readFileSync } = require("node:fs")
const { join } = require("node:path")
const { test } = require("node:test")
const ts = require("typescript")

const src = join(__dirname, "..", "src")

function load(name) {
  const { outputText } = ts.transpileModule(readFileSync(join(src, name), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const module = { exports: {} }
  const requireFn = (id) => (id.startsWith("./") ? load(id.slice(2).replace(/\.js$/, ".ts")) : require(id))
  new Function("exports", "module", "require", outputText)(module.exports, module, requireFn)
  return module.exports
}

const { recommendDictation, readMachine } = load("recommend.ts")
const { readSpeechWav } = load("wav.ts")

const GB = 1024 ** 3
const laptop = { platform: "linux", memory: 7.6 * GB, cpus: 8, disk: 50 * GB, runtime: true }
const pick = (change, language = "en-US") => {
  const { engine, model } = recommendDictation({ ...laptop, ...change }, language)
  return `${engine}/${model}`
}

test("a normal computer gets the most accurate model for its language", () => {
  assert.equal(pick({}), "nemotron/cohere-nano")
  assert.equal(pick({ platform: "win32" }, "de"), "nemotron/cohere-nano")
  assert.equal(pick({}, "ru"), "nemotron/q5_k_m")
  assert.equal(pick({}, "id"), "whispercpp/small-q5_1")
})

test("a computer that cannot run it gets the small model", () => {
  assert.equal(pick({ memory: 3.8 * GB }), "whispercpp/base-q5_1")
  assert.equal(pick({ cpus: 2 }), "whispercpp/base-q5_1")
  assert.equal(pick({ disk: 1 * GB }), "whispercpp/base-q5_1")
})

test("a missing native library falls back to whisper.cpp", () => {
  assert.equal(pick({ runtime: false }), "whispercpp/small-q5_1")
})

test("macOS always uses transcribe.cpp", () => {
  assert.equal(pick({ platform: "darwin", memory: 4 * GB }), "nemotron/cohere-nano")
  assert.equal(pick({ platform: "darwin" }, "id"), "nemotron/q5_k_m")
})

test("reads this computer", async () => {
  const machine = await readMachine(true)
  assert.ok(machine.memory > 0 && machine.cpus > 0 && machine.disk > 0)
})

function wav({ rate = 16000, channels = 1, bits = 16, size, extra = Buffer.alloc(0) } = {}) {
  const data = Buffer.from(new Int16Array([0, 16384, -32768]).buffer)
  const head = Buffer.alloc(36)
  head.write("RIFF", 0, "latin1")
  head.write("WAVEfmt ", 8, "latin1")
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(channels, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt16LE(bits, 34)
  const chunk = Buffer.alloc(8)
  chunk.write("data", 0, "latin1")
  chunk.writeUInt32LE(size ?? data.length, 4)
  return Buffer.concat([head, extra, chunk, data])
}

test("reads a recording without ffmpeg", () => {
  assert.deepEqual([...readSpeechWav(wav())], [0, 0.5, -1])
  const list = Buffer.concat([Buffer.from("LIST", "latin1"), Buffer.from([3, 0, 0, 0]), Buffer.from("abc\0", "latin1")])
  assert.equal(readSpeechWav(wav({ extra: list })).length, 3)
  assert.equal(readSpeechWav(wav({ size: 0xffffffff })).length, 3)
  assert.equal(readSpeechWav(wav({ size: 0 })).length, 3)
})

test("leaves other formats to ffmpeg", () => {
  assert.equal(readSpeechWav(wav({ rate: 48000 })), undefined)
  assert.equal(readSpeechWav(wav({ channels: 2 })), undefined)
  assert.equal(readSpeechWav(Buffer.from("not a recording at all")), undefined)
  assert.equal(readSpeechWav(Buffer.alloc(0)), undefined)
})
