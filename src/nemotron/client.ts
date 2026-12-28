import { spawn, type ChildProcess } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

/** Frees the GPU memory when nothing was dictated for this long. */
const IDLE_MS = 10 * 60 * 1000
const REQUEST_MS = 5 * 60 * 1000

export interface WorkerModel {
  backend: string
  languages: string[]
}

interface Waiter {
  resolve: (value: never) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

/** The process ended before it answered, as opposed to answering with an error. */
export class WorkerExit extends Error {}

/** Client of `worker.mjs`. The process starts on demand and stops when idle. */
export class TranscribeWorker {
  private child: ChildProcess | undefined
  private waiters = new Map<number, Waiter>()
  private idle: NodeJS.Timeout | undefined
  private nextId = 1

  private readonly script: string
  private readonly idleMs: number

  constructor(script = join(dirname(fileURLToPath(import.meta.url)), "worker.mjs"), idleMs = IDLE_MS) {
    this.script = script
    this.idleMs = idleMs
  }

  private start(): ChildProcess {
    if (this.child) return this.child

    // OpenCode is a compiled Bun or an Electron binary: these variables make it
    // run a script instead of starting another OpenCode.
    const child = spawn(process.execPath, [this.script], {
      env: { ...process.env, BUN_BE_BUN: "1", ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    })
    this.child = child

    let buffer = ""
    let stderr = ""

    child.stdout?.setEncoding("utf8")
    child.stdout?.on("data", (chunk: string) => {
      buffer += chunk
      const lines = buffer.split("\n")
      buffer = lines.pop() ?? ""
      for (const line of lines) this.receive(line)
    })
    child.stderr?.setEncoding("utf8")
    child.stderr?.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-2000)
    })
    // A write to a process that just died also reports the failure on "close".
    child.stdin?.on("error", () => {})

    const ended = (reason: string) => {
      if (this.child !== child) return
      this.child = undefined
      this.fail(new WorkerExit(reason))
    }
    child.once("error", (cause) => ended(cause.message))
    child.once("close", (code, signal) =>
      ended(`The transcription process stopped (${signal ?? code ?? "unknown"}). ${stderr.trim()}`.trim()),
    )

    return child
  }

  private receive(line: string) {
    let response: { id: number; ok: boolean; error?: string }
    try {
      response = JSON.parse(line)
    } catch {
      return // Native libraries may log to stdout.
    }

    const waiter = this.waiters.get(response?.id)
    if (!waiter) return
    this.waiters.delete(response.id)
    clearTimeout(waiter.timer)
    if (response.ok) waiter.resolve(response as never)
    else waiter.reject(new Error(response.error || "Transcription failed"))
    this.scheduleStop()
  }

  private fail(error: Error) {
    const waiters = [...this.waiters.values()]
    this.waiters.clear()
    for (const waiter of waiters) {
      clearTimeout(waiter.timer)
      waiter.reject(error)
    }
  }

  private scheduleStop() {
    clearTimeout(this.idle)
    if (this.waiters.size > 0) return
    this.idle = setTimeout(() => this.stop(), this.idleMs)
    this.idle.unref?.()
  }

  private request<T>(message: Record<string, unknown>): Promise<T> {
    clearTimeout(this.idle)
    const child = this.start()
    const id = this.nextId++

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters.delete(id)
        reject(new Error("The transcription took too long"))
        this.stop()
      }, REQUEST_MS)
      this.waiters.set(id, { resolve, reject, timer })
      child.stdin?.write(`${JSON.stringify({ id, ...message })}\n`)
    })
  }

  /** Whether the native library works on this computer. */
  async probe(): Promise<boolean> {
    try {
      return (await this.request<{ backends: number }>({ op: "probe" })).backends > 0
    } catch {
      return false
    }
  }

  load(file: string, backend: string): Promise<WorkerModel> {
    return this.request({ op: "load", file, backend })
  }

  transcribe(pcm: Float32Array, language?: string, style?: string): Promise<{ text: string; language: string }> {
    const audio = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString("base64")
    return this.request({ op: "transcribe", pcm: audio, language, style })
  }

  stop() {
    clearTimeout(this.idle)
    const child = this.child
    this.child = undefined
    this.fail(new WorkerExit("The transcription process was stopped"))
    child?.kill()
  }
}
