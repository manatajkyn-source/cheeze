/*
 * cheeze. ui / sound
 * Синтез всех звуков через Web Audio API: без аудиофайлов и библиотек.
 *
 * Палитра:
 *   move / capture — короткие «деревянные» щелчки фигур о доску;
 *   success        — мягкий двухнотный колокольчик (ре мажор);
 *   fail           — тихий глухой стук без резких нот;
 *   spark / flow / knight / crown — награды за серии 3 / 5 / 10 / 20,
 *     колокольчики с обертонами, тёплые подложки и лёгкая реверберация.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CheezeUI = root.CheezeUI || {};
    root.CheezeUI.createSound = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* Ноты в герцах: ре мажор / пентатоника — все награды звучат в одной тональности. */
  var NOTE = {
    D2: 73.42, D3: 146.83, A3: 220.00, D4: 293.66, Fs4: 369.99, A4: 440.00,
    B4: 493.88, D5: 587.33, E5: 659.25, Fs5: 739.99, A5: 880.00, B5: 987.77,
    D6: 1174.66, E6: 1318.51, Fs6: 1479.98, A6: 1760.00, D7: 2349.32
  };

  function createSound() {
    var ctx = null;
    var master = null;
    var dry = null;
    var wet = null;
    var noiseBuf = null;

    function buildReverb() {
      var rate = ctx.sampleRate;
      var len = Math.floor(rate * 1.9);
      var buf = ctx.createBuffer(2, len, rate);
      for (var ch = 0; ch < 2; ch++) {
        var data = buf.getChannelData(ch);
        var last = 0;
        for (var i = 0; i < len; i++) {
          var t = i / len;
          var white = Math.random() * 2 - 1;
          last = last * 0.7 + white * 0.3; // приглушаем высокие — «шёлковый» хвост
          var swell = Math.min(1, i / (rate * 0.012));
          data[i] = last * swell * Math.pow(1 - t, 2.7);
        }
      }
      return buf;
    }

    function buildNoise() {
      var len = Math.floor(ctx.sampleRate * 1.4);
      var buf = ctx.createBuffer(1, len, ctx.sampleRate);
      var data = buf.getChannelData(0);
      for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      return buf;
    }

    function ensure() {
      var host = typeof window !== 'undefined' ? window : globalThis;
      var Ctx = host.AudioContext || host.webkitAudioContext;
      if (!Ctx) return null;
      if (!ctx) {
        ctx = new Ctx();

        master = ctx.createGain();
        master.gain.value = 0.85;
        master.connect(ctx.destination);

        dry = ctx.createGain();
        dry.gain.value = 1;
        dry.connect(master);

        var reverb = ctx.createConvolver();
        reverb.buffer = buildReverb();
        var wetOut = ctx.createGain();
        wetOut.gain.value = 0.55;
        reverb.connect(wetOut);
        wetOut.connect(master);

        wet = ctx.createGain();
        wet.gain.value = 1;
        wet.connect(reverb);

        noiseBuf = buildNoise();
      }
      if (ctx.state === 'suspended') {
        try { ctx.resume(); } catch (err) { /* браузер сам разблокирует по жесту */ }
      }
      return ctx;
    }

    /** Отправляет голос в сухой тракт и (по желанию) в ревербератор. */
    function route(node, send) {
      node.connect(dry);
      if (send > 0) {
        var g = ctx.createGain();
        g.gain.value = send;
        node.connect(g);
        g.connect(wet);
      }
    }

    /**
     * Мягкий колокольчик: основной тон + пара обертонов + тёплая октава снизу.
     * detune в центах добавляет лёгкое мерцание, как у настоящих колокольчиков.
     */
    function bell(freq, at, gain, dur, send, opts) {
      opts = opts || {};
      var partials = [
        { ratio: 1, gain: 1, decay: 1 },
        { ratio: 2, gain: 0.24, decay: 0.62 },
        { ratio: 3.01, gain: 0.07, decay: 0.4 },
        { ratio: 0.5, gain: opts.warm ? 0.2 : 0.06, decay: 1.1 }
      ];
      for (var i = 0; i < partials.length; i++) {
        var p = partials[i];
        var osc = ctx.createOscillator();
        var g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq * p.ratio;
        osc.detune.value = (opts.detune || 0) * (0.5 + i * 0.25);
        var t0 = at + (opts.spread || 0) * i * 0.004;
        var life = dur * p.decay;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * p.gain), t0 + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + life);
        osc.connect(g);
        route(g, send);
        osc.start(t0);
        osc.stop(t0 + life + 0.05);
      }
    }

    /** Тёплая подложка: две слегка расстроенные синусоиды через низкочастотный фильтр. */
    function pad(freq, at, attack, hold, release, gain, send, cutoff) {
      var end = at + attack + hold + release;
      var lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = cutoff || 820;
      lp.Q.value = 0.4;

      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), at + attack);
      g.gain.setValueAtTime(Math.max(0.0002, gain), at + attack + hold);
      g.gain.exponentialRampToValueAtTime(0.0001, end);
      g.connect(lp);
      route(lp, send);

      [0, 7].forEach(function (detune) {
        var osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        osc.detune.value = detune;
        osc.connect(g);
        osc.start(at);
        osc.stop(end + 0.06);
      });
    }

    /** Деревянный стук фигуры: низкий тон с падением высоты + короткий шумовой щелчок. */
    function knock(at, low, high, gain, dur, send) {
      var osc = ctx.createOscillator();
      var og = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(low, at);
      osc.frequency.exponentialRampToValueAtTime(high, at + dur * 0.85);
      og.gain.setValueAtTime(0.0001, at);
      og.gain.exponentialRampToValueAtTime(gain, at + 0.004);
      og.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      osc.connect(og);
      route(og, send);
      osc.start(at);
      osc.stop(at + dur + 0.03);

      var src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.playbackRate.value = 0.9 + Math.random() * 0.2;
      var bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = Math.min(6000, low * 11.5);
      bp.Q.value = 1.15;
      var ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, at);
      ng.gain.exponentialRampToValueAtTime(gain * 0.75, at + 0.003);
      ng.gain.exponentialRampToValueAtTime(0.0001, at + dur * 0.6);
      src.connect(bp);
      bp.connect(ng);
      route(ng, send);
      src.start(at, Math.random() * 0.5, dur + 0.06);
    }

    /** Воздушный «вжух»: шум через узкий полосовой фильтр с плавным подъёмом и спадом. */
    function air(at, dur, gain, f0, f1, send) {
      var src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      var bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 3.2;
      bp.frequency.setValueAtTime(f0, at);
      bp.frequency.exponentialRampToValueAtTime(f1, at + dur);
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(gain, at + dur * 0.45);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      src.connect(bp);
      bp.connect(g);
      route(g, send);
      src.start(at);
      src.stop(at + dur + 0.05);
    }

    /** Низкий мягкий «выдох» для ошибки: без резких гармоник. */
    function sigh(at, f0, f1, gain, dur) {
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f0, at);
      osc.frequency.exponentialRampToValueAtTime(f1, at + dur);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(gain, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      osc.connect(g);
      route(g, 0.35);
      osc.start(at);
      osc.stop(at + dur + 0.04);
    }

    function arpeggio(notes, at, step, gain, dur, send) {
      notes.forEach(function (freq, i) {
        bell(freq, at + i * step, gain * (1 - i * 0.055), dur - i * 0.04, send, { detune: 3, warm: i === 0 });
      });
    }

    /* ------------------------------------------------------------------ */

    function playMove(t) {
      knock(t, 168, 98, 0.2, 0.07, 0.2);
    }

    function playCapture(t) {
      knock(t, 128, 70, 0.26, 0.09, 0.28);
      knock(t + 0.036, 250, 150, 0.085, 0.05, 0.18);
    }

    function playFail(t) {
      knock(t, 118, 80, 0.15, 0.085, 0.12);
      sigh(t + 0.02, 196, 155, 0.032, 0.26);
    }

    function playSuccess(t) {
      bell(NOTE.D5, t, 0.07, 0.55, 0.85, { detune: 2 });
      bell(NOTE.A5, t + 0.085, 0.058, 0.68, 0.95, { warm: true, detune: -2 });
    }

    function playSpark(t) {
      // 3 подряд: одна хрустальная нота и лёгкое эхо сверху.
      accentedBell(NOTE.D6, t + 0.06, 0.062, 1.0, 1.15);
      bell(NOTE.A6, t + 0.12, 0.026, 0.8, 1.25, { detune: 5 });
      air(t + 0.02, 0.5, 0.018, 3200, 7200, 0.9);
    }

    function playFlow(t) {
      // 5 подряд: восходящее арпеджио и мягкий воздушный след.
      var s = t + 0.05;
      arpeggio([NOTE.D5, NOTE.Fs5, NOTE.A5, NOTE.D6], s, 0.062, 0.06, 0.85, 1.0);
      bell(NOTE.Fs6, s + 0.27, 0.022, 0.9, 1.25, { detune: 6 });
      pad(NOTE.D4, s, 0.06, 0.2, 0.7, 0.022, 0.4);
      air(s + 0.04, 0.85, 0.028, 1700, 6200, 1.0);
    }

    function playKnight(t) {
      // 10 подряд: «галоп» из трёх тихих деревянных касаний, тёплая подложка
      // и сверкающий подъём — конь словно перепрыгивает через доску.
      var s = t + 0.04;
      pad(NOTE.D3, s, 0.08, 0.55, 1.0, 0.042, 0.4);
      pad(NOTE.A3, s + 0.04, 0.1, 0.5, 1.0, 0.03, 0.4, 900);
      knock(s + 0.02, 150, 96, 0.05, 0.06, 0.3);
      knock(s + 0.1, 176, 112, 0.042, 0.055, 0.3);
      knock(s + 0.16, 142, 88, 0.05, 0.06, 0.3);

      var run = s + 0.2;
      arpeggio([NOTE.A4, NOTE.D5, NOTE.Fs5, NOTE.A5, NOTE.D6, NOTE.Fs6], run, 0.075, 0.055, 1.05, 1.1);
      bell(NOTE.A5, run + 0.42, 0.03, 1.5, 1.4, { warm: true, detune: 4 });
      bell(NOTE.D7, run + 0.5, 0.016, 1.1, 1.4, { detune: -5 });
      air(s + 0.14, 1.0, 0.034, 520, 5200, 1.1);
      air(run + 0.3, 0.9, 0.018, 3600, 8400, 1.1);
    }

    function playCrown(t) {
      // 20 подряд: расширенная праздничная фраза — низкий гул, тёплый аккорд,
      // длинное арпеджио и хрустальные искры в реверберации.
      var s = t + 0.03;
      sigh(s, 82, 54, 0.13, 0.8);

      pad(NOTE.D3, s, 0.12, 0.95, 1.5, 0.04, 0.45, 700);
      pad(NOTE.A3, s + 0.02, 0.14, 0.9, 1.5, 0.031, 0.45, 800);
      pad(NOTE.Fs4, s + 0.05, 0.16, 0.8, 1.5, 0.024, 0.45, 1000);
      pad(NOTE.D4, s + 0.08, 0.18, 0.75, 1.5, 0.026, 0.45, 900);

      var run = s + 0.12;
      arpeggio(
        [NOTE.D5, NOTE.Fs5, NOTE.A5, NOTE.B5, NOTE.D6, NOTE.Fs6, NOTE.A6],
        run, 0.115, 0.056, 1.35, 1.2
      );
      bell(NOTE.D6, run + 0.85, 0.03, 1.8, 1.5, { warm: true, detune: 4 });

      // Искры: высокие тихие колокольчики с разными задержками.
      [[NOTE.E6, 1.0], [NOTE.D7, 1.14], [NOTE.A6, 1.3], [NOTE.Fs6, 1.46], [NOTE.D7, 1.62], [NOTE.A6, 1.8]]
        .forEach(function (pair, i) {
          bell(pair[0], s + pair[1], 0.022 - i * 0.002, 0.9 + i * 0.1, 1.5, { detune: i % 2 ? 7 : -6 });
        });

      air(s + 0.06, 1.6, 0.036, 750, 7600, 1.2);
      air(s + 1.0, 1.35, 0.02, 3200, 8800, 1.3);
    }

    function playStage(t) {
      // Активация этапа колеса: короткий стеклянный отклик.
      bell(NOTE.E6, t, 0.028, 0.55, 0.9, { detune: 4 });
      air(t, 0.28, 0.012, 4200, 8200, 0.8);
    }

    function playLevelUp(t) {
      // Новый материал: тёплый подхват, восходящее арпеджио и лёгкий воздушный след.
      var s = t + 0.02;
      pad(NOTE.D3, s, 0.08, 0.4, 0.9, 0.035, 0.4);
      pad(NOTE.A3, s + 0.03, 0.08, 0.36, 0.9, 0.026, 0.4, 900);
      arpeggio([NOTE.D5, NOTE.Fs5, NOTE.A5, NOTE.D6], s + 0.06, 0.07, 0.05, 0.9, 1.1);
      bell(NOTE.Fs6, s + 0.36, 0.022, 0.9, 1.2, { detune: 5 });
      air(s + 0.04, 0.8, 0.026, 1200, 5200, 1.0);
    }

    function playDiamond(t) {
      // Открытие Diamond: хрустальные высокие колокольчики, искры и воздушный вихрь.
      var s = t + 0.02;
      pad(NOTE.D4, s, 0.1, 0.6, 1.2, 0.03, 0.5, 1200);
      pad(NOTE.A4, s + 0.03, 0.12, 0.55, 1.2, 0.024, 0.5, 1400);
      arpeggio([NOTE.D6, NOTE.Fs6, NOTE.A6, NOTE.D7], s + 0.06, 0.085, 0.045, 1.25, 1.4);
      bell(NOTE.E6, s + 0.5, 0.022, 1.4, 1.4, { detune: 7 });
      bell(NOTE.A6, s + 0.68, 0.018, 1.5, 1.5, { detune: -5 });
      air(s + 0.04, 1.1, 0.03, 2600, 9000, 1.2);
      air(s + 0.6, 1.2, 0.018, 5200, 9800, 1.4);
    }

    function accentedBell(freq, at, gain, dur, send) {
      bell(freq, at, gain, dur, send, { detune: 3, spread: 1 });
    }

    function play(kind) {
      var c = ensure();
      if (!c) return;
      var t = c.currentTime + 0.012;
      switch (kind) {
        case 'move': playMove(t); break;
        case 'capture': playCapture(t); break;
        case 'fail': playFail(t); break;
        case 'success': playSuccess(t); break;
        case 'stage': playStage(t); break;
        case 'levelup': playLevelUp(t); break;
        case 'diamond': playDiamond(t); break;
        case 'spark': playSpark(t); break;
        case 'flow': playFlow(t); break;
        case 'knight': playKnight(t); break;
        case 'crown': playCrown(t); break;
        default: playMove(t);
      }
    }

    return {
      play: play,
      /** Создаёт и будит аудиоконтекст по первому жесту пользователя. */
      unlock: function () { ensure(); }
    };
  }

  return createSound;
});
