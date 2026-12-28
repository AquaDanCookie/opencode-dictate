import { statfs } from "node:fs/promises"
import { availableParallelism, homedir, totalmem } from "node:os"
import { COHERE_LANGUAGES, NEMOTRON_LANGUAGES, baseLanguage } from "./languages.js"

const GB = 1024 ** 3

export interface Machine {
  platform: string
  memory: number
  cpus: number
  /** Free bytes where the models go. */
  disk: number
  /** The transcribe.cpp library loads on this computer. */
  runtime: boolean
}

export interface Recommendation {
  engine: "nemotron" | "whispercpp"
  model: string
}

/**
 * The best local model a computer can run comfortably, for a new install.
 *
 * Cohere Nano transcribes faster than real time on four CPU cores, so a GPU is
 * not required. It takes about 1 GB of memory while loaded, which is too much
 * next to OpenCode on a 4 GB computer.
 */
export function recommendDictation(machine: Machine, language: string): Recommendation {
  const code = baseLanguage(language)
  const capable = machine.memory >= 5.5 * GB && machine.cpus >= 4 && machine.disk >= 2 * GB

  // macOS has no whisper.cpp download.
  if (machine.platform === "darwin" || (capable && machine.runtime)) {
    if (COHERE_LANGUAGES.includes(code)) return { engine: "nemotron", model: "cohere-nano" }
    if (machine.platform === "darwin" || NEMOTRON_LANGUAGES.some((entry) => entry.code === code)) {
      return { engine: "nemotron", model: "q5_k_m" }
    }
  }

  return { engine: "whispercpp", model: capable ? "small-q5_1" : "base-q5_1" }
}

export async function readMachine(runtime: boolean): Promise<Machine> {
  let disk = Number.POSITIVE_INFINITY
  try {
    const stats = await statfs(homedir())
    disk = stats.bavail * stats.bsize
  } catch {
    // Not every file system reports it. The download fails cleanly if it is full.
  }
  return { platform: process.platform, memory: totalmem(), cpus: availableParallelism(), disk, runtime }
}
