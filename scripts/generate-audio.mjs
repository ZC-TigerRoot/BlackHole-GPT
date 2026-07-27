import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const destination = resolve("public/gargantua/audio/gargantua-ambience.wav");
const sampleRate = 22050;
const seconds = 18;
const sampleCount = sampleRate * seconds;
const dataBytes = sampleCount * 2;
const wav = Buffer.alloc(44 + dataBytes);

wav.write("RIFF", 0);
wav.writeUInt32LE(36 + dataBytes, 4);
wav.write("WAVE", 8);
wav.write("fmt ", 12);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(sampleRate, 24);
wav.writeUInt32LE(sampleRate * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write("data", 36);
wav.writeUInt32LE(dataBytes, 40);

let brown = 0;
let randomState = 0x2f6e2b1;
const random = () => {
  randomState = (1664525 * randomState + 1013904223) >>> 0;
  return randomState / 0xffffffff;
};

for (let index = 0; index < sampleCount; index += 1) {
  const time = index / sampleRate;
  const loopPhase = time / seconds;
  const loopEnvelope = Math.sin(Math.PI * loopPhase) ** 0.16;
  const pulse = 0.72 + 0.28 * Math.sin(Math.PI * 2 * time * 0.061);
  const sub =
    Math.sin(Math.PI * 2 * 36 * time) * 0.2 +
    Math.sin(Math.PI * 2 * 48 * time + Math.sin(time * 0.17) * 0.7) * 0.13 +
    Math.sin(Math.PI * 2 * 72 * time + 1.1) * 0.055;
  brown = brown * 0.994 + (random() * 2 - 1) * 0.006;
  const air = brown * 0.13 + Math.sin(Math.PI * 2 * 0.11 * time) * brown * 0.09;
  const sample = Math.tanh((sub * pulse + air) * loopEnvelope * 1.15);
  wav.writeInt16LE(Math.round(sample * 32767), 44 + index * 2);
}

mkdirSync(dirname(destination), { recursive: true });
writeFileSync(destination, wav);
console.log(`Generated ${destination} (${(wav.length / 1024).toFixed(1)} KiB)`);
