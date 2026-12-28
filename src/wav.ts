/**
 * Reads the samples of a 16 kHz mono 16-bit WAV, the format OpenCode Desktop
 * records in. Returns undefined for anything else, which needs ffmpeg.
 */
export function readSpeechWav(file: Buffer): Float32Array | undefined {
  if (file.length < 12 || file.toString("latin1", 0, 4) !== "RIFF" || file.toString("latin1", 8, 12) !== "WAVE") {
    return undefined
  }

  let supported = false
  for (let offset = 12; offset + 8 <= file.length; ) {
    const id = file.toString("latin1", offset, offset + 4)
    const size = file.readUInt32LE(offset + 4)
    const start = offset + 8

    if (id === "fmt " && start + 16 <= file.length) {
      const format = file.readUInt16LE(start)
      supported =
        (format === 1 || format === 0xfffe) &&
        file.readUInt16LE(start + 2) === 1 &&
        file.readUInt32LE(start + 4) === 16000 &&
        file.readUInt16LE(start + 14) === 16
    }

    if (id === "data") {
      if (!supported) return undefined
      // A recorder that streams its output leaves the size as 0 or 0xffffffff.
      const end = size === 0 ? file.length : Math.min(file.length, start + size)
      const samples = new Float32Array(Math.floor((end - start) / 2))
      for (let index = 0; index < samples.length; index++) samples[index] = file.readInt16LE(start + index * 2) / 32768
      return samples
    }

    offset = start + size + (size % 2)
  }

  return undefined
}
