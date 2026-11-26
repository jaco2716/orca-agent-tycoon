// Small synthesized sounds; no audio files. Browsers only allow sound after a click in the frame,
// so the panel calls unlockAudio() on the first press and stays silent until then.
let ctx: AudioContext | null = null

export function unlockAudio(): void {
  try {
    ctx ??= new AudioContext()
    void ctx.resume()
  } catch {
    ctx = null
  }
}

function tone(freq: number, start: number, length: number, type: OscillatorType = 'sine', volume = 0.07): void {
  if (!ctx || ctx.state !== 'running') return
  const at = ctx.currentTime + start
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = type
  osc.frequency.value = freq
  gain.gain.setValueAtTime(volume, at)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
  osc.connect(gain).connect(ctx.destination)
  osc.start(at)
  osc.stop(at + length)
}

/** An agent finished: a two-tone pling. */
export function playDone(): void {
  tone(880, 0, 0.14)
  tone(1320, 0.12, 0.22)
}

/** An agent waits for permission: two knocks. */
export function playKnock(): void {
  tone(170, 0, 0.09, 'triangle', 0.16)
  tone(150, 0.17, 0.09, 'triangle', 0.16)
}

export function playAchievement(): void {
  tone(660, 0, 0.12)
  tone(880, 0.1, 0.12)
  tone(1320, 0.2, 0.3)
}
