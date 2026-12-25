import { useEffect, useRef, useState } from 'react';

type Sound = 'off' | 'rain' | 'brown' | 'cafe';

const LABEL: Record<Sound, string> = {
  off: 'Off',
  rain: 'Rain',
  brown: 'Brown noise',
  cafe: 'Café hum',
};

/**
 * Lightweight ambient sound generator — no assets, everything is synthesised in
 * the browser with the Web Audio API. Purely a local comfort feature.
 */
export function AmbientSound() {
  const [sound, setSound] = useState<Sound>('off');
  const [volume, setVolume] = useState(0.35);
  const ctxRef = useRef<AudioContext | null>(null);
  const nodesRef = useRef<{ gain: GainNode; stop: () => void } | null>(null);

  useEffect(() => {
    return () => nodesRef.current?.stop();
  }, []);

  useEffect(() => {
    nodesRef.current?.gain.gain.setTargetAtTime(volume, ctxRef.current?.currentTime ?? 0, 0.05);
  }, [volume]);

  function stop() {
    nodesRef.current?.stop();
    nodesRef.current = null;
  }

  function play(kind: Sound) {
    stop();
    if (kind === 'off') return;

    const ctx = ctxRef.current ?? new AudioContext();
    ctxRef.current = ctx;
    void ctx.resume();

    const bufferSize = 2 * ctx.sampleRate;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    if (kind === 'brown') {
      let last = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.5;
      }
    } else if (kind === 'rain') {
      for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * 0.5;
    } else {
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * 0.35 + Math.sin(i / 400) * 0.02;
      }
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    if (kind === 'brown') {
      filter.type = 'lowpass';
      filter.frequency.value = 500;
    } else if (kind === 'rain') {
      filter.type = 'highpass';
      filter.frequency.value = 900;
    } else {
      filter.type = 'bandpass';
      filter.frequency.value = 380;
      filter.Q.value = 0.7;
    }

    const gain = ctx.createGain();
    gain.gain.value = volume;

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start();

    nodesRef.current = { gain, stop: () => { try { src.stop(); } catch { /* already stopped */ } } };
  }

  function choose(kind: Sound) {
    setSound(kind);
    play(kind);
  }

  return (
    <section className="glass rounded-3xl p-5 shadow-xl">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-xs font-bold uppercase tracking-wide text-sand/45">Ambient sound</h3>
        <span className="text-[11px] font-semibold text-sand/40">
          {sound === 'off' ? 'Silent' : LABEL[sound]}
        </span>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {(['off', 'rain', 'brown', 'cafe'] as Sound[]).map((k) => (
          <button
            key={k}
            onClick={() => choose(k)}
            className={`rounded-lg border px-1 py-2 text-[11px] font-semibold transition ${
              sound === k
                ? 'border-mint/50 bg-mint/15 text-mint'
                : 'border-sand/12 text-sand/55 hover:text-sand'
            }`}
          >
            {k === 'off' ? 'Off' : k === 'rain' ? '🌧' : k === 'brown' ? '🟤' : '☕'}
          </button>
        ))}
      </div>

      <label className="mt-4 flex items-center gap-3">
        <span className="text-[11px] font-semibold text-sand/45">Vol</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={volume}
          onChange={(e) => setVolume(Number(e.target.value))}
          className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-sand/15 accent-mint"
        />
      </label>
    </section>
  );
}
