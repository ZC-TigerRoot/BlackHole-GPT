import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const htmlUrl = new URL("public/gargantua/index.html", root);
const scriptUrl = new URL("public/gargantua/main.js", root);
const stylesUrl = new URL("public/gargantua/styles.css", root);

test("ships a self-contained native static application", async () => {
  const [html, script, styles, three, threeCore, orbit, audio] = await Promise.all([
    readFile(htmlUrl, "utf8"),
    readFile(scriptUrl, "utf8"),
    readFile(stylesUrl, "utf8"),
    readFile(new URL("public/gargantua/vendor/three.module.js", root)),
    readFile(new URL("public/gargantua/vendor/three.core.js", root)),
    readFile(new URL("public/gargantua/vendor/OrbitControls.js", root)),
    readFile(new URL("public/gargantua/audio/gargantua-ambience.wav", root)),
  ]);

  assert.match(html, /<canvas id="spacetime"/);
  assert.match(html, /import\("\.\/main\.js"\)/);
  assert.match(script, /from "\.\/vendor\/three\.module\.js"/);
  assert.doesNotMatch(html + script + styles, /https?:\/\//);
  assert.ok(three.length > 500_000, "local Three.js vendor should be present");
  assert.ok(threeCore.length > 1_000_000, "local Three.js core should be present");
  assert.match(orbit.toString("utf8"), /class OrbitControls/);
  assert.equal(audio.subarray(0, 4).toString(), "RIFF");
  assert.equal(audio.subarray(8, 12).toString(), "WAVE");
});

test("implements Schwarzschild ray integration and relativistic disk optics", async () => {
  const script = await readFile(scriptUrl, "utf8");
  assert.match(script, /#define MAX_STEPS 240/);
  assert.match(script, /-1\.5 \* uMass \* uLens \* hSquared/);
  assert.match(script, /horizon = 2\.0 \* uMass/);
  assert.match(script, /minRadiusM - 3\.0/);
  assert.match(script, /previous\.y \* position\.y < 0\.0/);
  assert.match(script, /diskHits < 7\.5/);
  assert.match(script, /dopplerFactor/);
  assert.match(script, /gravitational/);
  assert.match(script, /deepSky/);
  assert.match(script, /fbm/);
});

test("exposes exactly 21 live parameters and all acceptance controls", async () => {
  const [html, script] = await Promise.all([
    readFile(htmlUrl, "utf8"),
    readFile(scriptUrl, "utf8"),
  ]);
  const parameterBlock = script.match(/const parameterDefinitions = \[([\s\S]*?)\n\];/);
  assert.ok(parameterBlock);
  assert.equal((parameterBlock[1].match(/\{ id:/g) || []).length, 21);
  assert.equal((html.match(/class="view-button/g) || []).length, 4);
  assert.equal((html.match(/<option value="[0-9]"/g) || []).length, 10);
  assert.match(script, /const qualityProfiles = \{/);
  assert.match(script, /webglcontextlost/);
  assert.match(script, /localStorage/);
  assert.match(script, /window\.__GARGANTUA__/);
  assert.match(script, /url\.searchParams\.get\("shot"\)/);
  assert.match(script, /aces\(/i);
});
