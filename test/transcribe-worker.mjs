#!/usr/bin/env node
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { TranscribeWorker, WorkerExit } from "../src/nemotron/client.ts"

const dir = mkdtempSync(join(tmpdir(), "transcribe-worker-"))
const script = join(dir, "worker.mjs")
writeFileSync(
  script,
  `import { createInterface } from "node:readline"
console.log("native library banner")
for await (const line of createInterface({ input: process.stdin })) {
  const { id, op, file, pcm } = JSON.parse(line)
  if (file === "crash") process.abort()
  if (file === "bad") console.log(JSON.stringify({ id, ok: false, error: "bad model" }))
  else if (op === "probe") console.log(JSON.stringify({ id, ok: true, backends: 1 }))
  else if (op === "load") console.log(JSON.stringify({ id, ok: true, backend: "test", languages: ["en"], pid: process.pid }))
  else console.log(JSON.stringify({ id, ok: true, text: String(Buffer.from(pcm, "base64").length), language: "en" }))
}
`,
)
after(() => rmSync(dir, { recursive: true, force: true }))

test("answers requests and ignores other output", async () => {
  const worker = new TranscribeWorker(script)
  assert.equal((await worker.load("model", "auto")).backend, "test")
  assert.equal((await worker.transcribe(new Float32Array(10))).text, "40")
  worker.stop()
})

test("reports an error without stopping the process", async () => {
  const worker = new TranscribeWorker(script)
  const { pid } = await worker.load("model", "auto")
  await assert.rejects(worker.load("bad", "auto"), (error) => !(error instanceof WorkerExit) && /bad model/.test(error.message))
  assert.equal((await worker.load("model", "auto")).pid, pid)
  worker.stop()
})

test("reports a crash and starts again on the next request", async () => {
  const worker = new TranscribeWorker(script)
  await assert.rejects(worker.load("crash", "auto"), WorkerExit)
  assert.equal((await worker.load("model", "auto")).backend, "test")
  worker.stop()
})

test("a library that cannot start means the computer is not supported", async () => {
  const worker = new TranscribeWorker(script)
  assert.equal(await worker.probe(), true)
  worker.stop()

  const broken = join(dir, "broken.mjs")
  writeFileSync(broken, "process.abort()")
  assert.equal(await new TranscribeWorker(broken).probe(), false)
})

test("stops when idle", async () => {
  const worker = new TranscribeWorker(script, 50)
  const { pid } = await worker.load("model", "auto")
  await new Promise((resolve) => setTimeout(resolve, 400))
  assert.throws(() => process.kill(pid, 0))
  worker.stop()
})
