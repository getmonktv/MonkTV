Read by `scripts/gen-caps.ts`. Research, not device tests. `X→Y lib`: the value changes from X to Y with that library.

| Capability | Android / Android TV | iOS / iPadOS | tvOS | Tizen | webOS | VIDAA | Vega OS | Chrome / Edge | Firefox | Safari | Desktop (Electron; mpv before) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| MKV | ✅ | ❌ᵛ→✅ᵛ VLCKitᴬ | ❌ᵛ→✅ᵛ TVVLCKitᴬ | ✅¹ | ✅¹ | ⚠️¹ | ✅¹ | ⚠️¹ | ✅¹ | ❌ | ✅→⚠️¹ Electronᴹ |
| HLS live | ✅ | ✅ | ✅ | ✅ | ✅⁸ | ✅⁸ | ✅⁸ | ✅⁸ | ✅⁸ | ✅ | ⚠️⁸→✅ hls.jsᴸ |
| MPEG-TS live (IPTV `.ts`) | ⚠️⁹→✅ᵛ libVLCᴰ | ❌ᵛ→✅ᵛ VLCKitᴬ | ❌ᵛ→✅ᵛ TVVLCKitᴬ | ⚠️⁹ | ⚠️⁹ | ⚠️⁹ | ⚠️⁹ | ✅⁹ | ✅⁹ | ✅⁹ | ✅→✅⁹ mpegts.jsᴸ |
