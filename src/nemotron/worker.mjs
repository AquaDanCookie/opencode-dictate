/**
 * Runs transcribe.cpp in its own process, so a crash in the native library or
 * the GPU driver does not take the OpenCode server down.
 *
 * Protocol: one JSON object per line. `{id, op: "probe"}`, `{id, op: "load", file, backend}` and
 * `{id, op: "transcribe", pcm, language, style}` answer `{id, ok, ...}`.
 */
import { createInterface } from "node:readline"
import { getAvailableBackendsAsync, TranscribeModel } from "transcribe-cpp"

let model
let loaded = ""

const operations = {
  /** Starts the compute backends, which is where an unsupported computer fails. */
  async probe() {
    return { backends: (await getAvailableBackendsAsync()).length }
  },

  async load({ file, backend }) {
    const key = `${backend}:${file}`
    if (loaded !== key) {
      model?.dispose()
      model = undefined
      loaded = ""
      model = await TranscribeModel.load(file, { backend })
      loaded = key
      // The first run compiles the GPU shaders. Do it before there is real audio.
      await model.transcribe(new Float32Array(16000), { timestamps: "none" })
    }
    return { backend: model.backend, languages: model.capabilities.languages ?? [] }
  },

  async transcribe({ pcm, language, style }) {
    const bytes = Buffer.from(pcm, "base64")
    const samples = new Float32Array(new Uint8Array(bytes).buffer)
    const result = await model.transcribe(samples, {
      timestamps: "none",
      ...(language ? { language } : {}),
      ...(style ? { transcriptStyle: style } : {}),
    })
    return { text: result.text, language: result.language || "" }
  },
}

for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line)
  let response
  try {
    response = { id: request.id, ok: true, ...(await operations[request.op](request)) }
  } catch (cause) {
    response = { id: request.id, ok: false, error: cause instanceof Error ? cause.message : String(cause) }
  }
  process.stdout.write(`${JSON.stringify(response)}\n`)
}

process.exit(0)
