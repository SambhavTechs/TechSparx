// Society: who people are to each other, and to you.
//
//   Status     Just Starting Out, Working Life, Professional, Wealthy or Community Leader. It colours what they
//              talk about, how fast they walk and what fills their day.
//   Voice      six ways of speaking on top of the accent: natural, deep, soft, bright, gravelly, energetic.
//   Nature     warmth, patience and boldness, fixed for each person, decide how they take things.
//   Memory     everyone remembers whom they have met and how it went. Friends seek each other out; people who
//              fell out keep their distance. It is saved with the project.
//   You        while playing you can greet, compliment, joke, ask about work or say sorry. What comes back
//              depends on their nature, on your history, and on how often you have walked into them.
//   Crowds     people see a collision coming and step aside to their right, as people do.

import * as THREE from 'three';

export const STATUS = {
  starting: { name: 'Just Starting Out', pace: 1.08, wants: { curiosity: 0.006, social: 0.003 } },
  working: { name: 'Working Life', pace: 1.04, wants: { tinker: 0.007, energy: -0.003 } },
  professional: { name: 'Professional', pace: 1.12, wants: { tinker: 0.004, curiosity: 0.002 } },
  wealthy: { name: 'Wealthy', pace: 0.88, wants: { curiosity: 0.004, energy: -0.001 } },
  leader: { name: 'Community Leader', pace: 0.96, wants: { social: 0.01 } },
};
export const VOICES = {
  natural: { name: 'Natural', pitch: 1, rate: 1 }, deep: { name: 'Deep and calm', pitch: 0.72, rate: 0.93 }, soft: { name: 'Soft', pitch: 1.14, rate: 0.9, volume: 0.75 },
  bright: { name: 'Bright', pitch: 1.28, rate: 1.05 }, gravelly: { name: 'Gravelly', pitch: 0.58, rate: 0.88 }, energetic: { name: 'Energetic', pitch: 1.1, rate: 1.2 },
};

const { clamp } = THREE.MathUtils;
const some = (list) => list[Math.floor(Math.random() * list.length)];
const T = (street, presidential, local) => ({ street, presidential, local });

const WORK = {
  starting: T(['Got an interview Thursday. First proper one.', 'Night classes, day shifts. I’ll get there.'], ['I am studying law, though I would rather paint.', 'My first post at the ministry begins in spring.'], ['I’m training to be a nurse. Third week in!', 'Still figuring it out, honestly. This week it’s baking.']),
  working: T(['I lay brick. Half this street stands up because of my crew.', 'Garage work. If it’s got wheels, I’ve fixed it.'], ['I keep the estate’s clocks. All forty of them.', 'I restore old furniture. Patience is the whole trade.'], ['I drive the number nine bus. Yes, the late one.', 'Early shift at the bakery. That’s why I smell of cinnamon.']),
  professional: T(['Software. Taught myself on a borrowed laptop.', 'I’m an engineer now. My old teachers can’t believe it.'], ['I practise architecture. Those cornices are not mine, thankfully.', 'I advise on trade agreements. It is quieter than it sounds.'], ['I’m a vet. Mostly cats with opinions.', 'I teach physics at the school up the road.']),
  wealthy: T(['Built a delivery company from one bike. True story.', 'I own the corner building now. I used to sleep in its doorway.'], ['The family foundation keeps me occupied.', 'One collects paintings, and then one needs more walls.'], ['Sold my little app, bought a little boat. No regrets.', 'We did well with the hotel. It still needs a new roof.']),
  leader: T(['I run the youth club. Forty kids, two footballs, zero quiet.', 'People bring me problems. I bring them to the council, loudly.'], ['I chair the residents’ council. Do bring your concerns.', 'I represent this district. My door is open on Mondays.'], ['I organise the street market. Want a stall?', 'I look after the community garden. Mind the seedlings!']),
};
const GREET = {
  friend: T(['There’s my people! How you been?', 'Ay, good to see you again. For real.'], ['Ah, a familiar face. How very good to see you.', 'My friend. I had hoped we might meet again.'], ['Oh, it’s you! I was just thinking about you.', 'Hey, you! Come here, how’ve you been?']),
  known: T(['You again. All good?', 'Back on the block, I see.'], ['We meet again. I trust you are well.', 'Good day once more.'], ['Oh, hello again!', 'Hi, we’ve met, haven’t we?']),
  cold: T(['Oh. It’s you.', 'Yeah, keep walking.'], ['I see you have returned.', 'We have little to discuss, I think.'], ['Um. Hi, I suppose.', 'Please just watch where you’re going today.']),
};
const BUMP = {
  second: T(['Twice? Come on, now you’re doing it on purpose.', 'That’s two. I’m counting.'], ['Again? I must ask you to be more careful.', 'That is the second time. Please.'], ['Okay, ow. Again?', 'You really need to look up when you walk.']),
  enough: T(['Nah, I’m out. You’ve got the whole street.', 'That’s it. I’m gone.'], ['This is intolerable. Good day to you.', 'I shall take my walk elsewhere.'], ['Right, I’m going over there. Away from you.', 'I can’t with this. Bye!']),
};
const ACTS = {
  compliment: { say: T(['Gotta say, you carry yourself well.', 'That look? Respect.'], ['You have impeccable taste, if I may say so.', 'You wear that splendidly.'], ['You’ve got such a good energy!', 'I really like your style.']), gain: 0.16,
    good: T(['Ha, appreciate that. Made my day.', 'See, you get it.'], ['You are too kind. Thank you.', 'How gracious of you.'], ['Aw, thank you! That’s so nice.', 'Stop it. No, carry on, actually.']), bad: T(['Smooth words. We’ll see.', 'Mm. What do you want?'], ['Flattery. How novel.', 'I see. Thank you.'], ['Um, thanks? I guess.', 'Bit much, but okay.']) },
  joke: { say: T(['Why did the ladder get promoted? It knew how to move up.', 'My wallet’s like an onion. I open it and cry.'], ['A diplomat, I am told, is one who thinks twice before saying nothing.', 'I told my tailor a joke. It was in stitches.'], ['I used to hate facial hair, but then it grew on me.', 'What do you call a lazy kangaroo? A pouch potato.']), gain: 0.12,
    good: T(['Ha! That’s terrible. Do another one.', 'Okay, okay, that got me.'], ['Ha! Rather good. I shall borrow that.', 'Oh, very droll.'], ['Ha ha! I’m telling everyone that.', 'That’s so bad. I love it.']), bad: T(['…Nah.', 'Don’t quit your day job.'], ['I am afraid I do not follow.', 'Quite.'], ['Oh. Was that the joke?', 'Heh. Right.']) },
  work: { say: T(['What do you do for work?', 'What’s your hustle these days?'], ['May I ask what occupies your days?', 'And what is your profession?'], ['So what do you do?', 'What keeps you busy?']), gain: 0.07 },
  sorry: { say: T(['My bad about before. For real.', 'I was out of line. Sorry.'], ['I owe you an apology.', 'Forgive my earlier clumsiness.'], ['I’m really sorry about earlier.', 'Sorry for bumping into you. Honestly.']), gain: 0.3,
    good: T(['We’re good. Takes guts to say that.', 'All forgiven. Watch your feet, though.'], ['Think nothing more of it.', 'Your apology is accepted, gladly.'], ['Aw, it’s fine! Don’t worry about it.', 'Forgotten already.']), bad: T(['Yeah, well. Show me, don’t tell me.', 'Give it time.'], ['I appreciate the gesture. Good day.', 'We shall see.'], ['Okay. I just need a minute.', 'Thanks, but I’m still a bit cross.']) },
};
const FALLOUT = T(['Nah, you’re wrong about that one.', 'We are not agreeing on this.'], ['I must respectfully disagree.', 'I find that a rather poor argument.'], ['Hmm, I don’t think that’s fair.', 'Let’s just talk about something else.']);

export const ACT_KEYS = { 1: 'compliment', 2: 'joke', 3: 'work', 4: 'sorry' };
export const ACT_NAMES = { compliment: 'Compliment', joke: 'Joke', work: 'Ask about work', sorry: 'Say sorry' };

export function initSociety(app) {
  const { $, state, world } = app;
  const isPerson = (o) => !!o?.userData.person && o.parent === world;
  const who = (o) => app.livingHumans.personaOf(o);
  const nature = (o) => { const f = who(o).face ?? [0.5, 0.5, 0.5, 0.5]; return { warmth: 0.25 + 0.75 * f[1], patience: 0.2 + 0.8 * f[2], bold: f[3] }; };

  /* -------------------------------------------------------------- memory */

  const bonds = (o) => { o.userData.mind = { ...o.userData.mind, bonds: o.userData.mind?.bonds ?? {} }; return o.userData.mind.bonds; };
  const keyOf = (other) => (other ? String(other.userData.id) : 'visitor');
  const bond = (o, other) => { const all = bonds(o), k = keyOf(other); return all[k] ??= { feel: 0, met: 0 }; };
  const feels = (o, other) => o.userData.mind?.bonds?.[keyOf(other)]?.feel ?? 0;
  function change(o, other, by) { const b = bond(o, other); b.feel = +clamp(b.feel + by, -1, 1).toFixed(3); return b; }
  const word = (v) => (v > 0.55 ? 'close friend' : v > 0.2 ? 'friend' : v < -0.45 ? 'avoids' : v < -0.12 ? 'cool towards' : 'knows');

  // How a chat between two people turned out: alike people get on more easily, short tempers do not.
  function met(a, b) {
    const A = who(a), B = who(b), na = nature(a), nb = nature(b), alike = (A.up === B.up ? 0.1 : 0) + (A.status === B.status ? 0.08 : 0);
    const clash = Math.random() < 0.22 * (2 - na.patience - nb.patience);
    const d = clash ? -0.2 - Math.random() * 0.15 : 0.08 + alike + 0.12 * Math.min(na.warmth, nb.warmth);
    for (const [x, y] of [[a, b], [b, a]]) { change(x, y, d).met++; app.humans?.setMood?.(x, clash ? 'focused' : 'happy'); }
    if (clash && !app.cinema?.busy) app.livingHumans.overhear(a, some(FALLOUT[A.up]));
    return clash;
  }

  /* ------------------------------------------------------------- choosing */

  const mate = (o, list) => { const h = list.filter((m) => feels(o, m) > -0.3); return h.sort((x, y) => (x.position.distanceTo(o.position) - 5 * feels(o, x)) - (y.position.distanceTo(o.position) - 5 * feels(o, y)))[0] ?? null; };
  const pace = (o) => (STATUS[who(o).status]?.pace ?? 1) * (0.92 + 0.16 * nature(o).bold);
  function live(o, b, dt) {                                  // a day has its own shape: work, errands, company, rest
    const s = STATUS[who(o).status], n = nature(o);
    if (!s) return;
    for (const [k, v] of Object.entries(s.wants)) b.drives[k] = clamp(b.drives[k] + v * dt, 0, 1);
    b.drives.social = clamp(b.drives.social + 0.006 * (n.warmth - 0.5) * dt, 0, 1);
  }

  // Look a second and a half ahead: whoever is on course to meet you, you both step to the right.
  const was = new WeakMap(), rel = new THREE.Vector3(), push = new THREE.Vector3();
  app.frameHooks.push((dt) => { for (const o of world.children) if (isPerson(o)) { const w = was.get(o); if (!w) { was.set(o, { p: o.position.clone(), v: new THREE.Vector3() }); continue; } w.v.lerp(rel.copy(o.position).sub(w.p).divideScalar(Math.max(dt, 1e-3)).clampLength(0, 5), Math.min(1, dt * 8)); w.p.copy(o.position); } });
  function steer(o, dir, speed, h) {
    push.set(0, 0, 0);
    for (const other of world.children) {
      if (other === o || !isPerson(other) || !other.visible || other.userData.hole || Math.abs(other.position.y - o.position.y) > 1.2) continue;
      const dx = other.position.x - o.position.x, dz = other.position.z - o.position.z, d = Math.hypot(dx, dz);
      if (d > 3.2 * h || d < 1e-3) continue;
      const near = 0.5 * h * (1 - 0.25 * clamp(feels(o, other), -1, 1));                       // personal space: less for friends, more for people they avoid
      const ahead = (dx * dir.x + dz * dir.z) / d;
      if (d < near) {                                        // too close: give way sideways rather than stopping face to face
        const k = (near - d) / near, back = Math.max(0, ahead) * k * 0.9;
        push.add(rel.set(-dx / d, 0, -dz / d).multiplyScalar(k * 0.9)).addScaledVector(dir, back * 0.85);
        if (ahead > 0.3) push.add(rel.set(-dir.z, 0, dir.x).multiplyScalar(0.55 + 0.5 * k));
      }
      const v = was.get(other)?.v, vx = dir.x * speed - (v?.x ?? 0), vz = dir.z * speed - (v?.z ?? 0), vv = vx * vx + vz * vz;
      if (vv < 0.02) continue;
      const t = (dx * vx + dz * vz) / vv;
      if (t <= 0 || t > 1.6) continue;
      const miss = Math.hypot(dx - vx * t, dz - vz * t);
      if (miss > 0.55 * h) continue;
      push.add(rel.set(-dir.z, 0, dir.x).multiplyScalar((1 - miss / (0.55 * h)) * (1 - t / 1.6) * 1.1));
    }
    return push.clampLength(0, 1.1);
  }

  /* ---------------------------------------------------------------- words */

  const temper = new WeakMap();                              // recent bumps, forgotten after a while
  function line(o, topic, other = app.possessed ?? null) {
    const up = who(o).up, b = bond(o, other);
    if (topic === 'bump') {
      const now = performance.now() / 1000, t = temper.get(o) ?? { n: 0, at: -99 };
      t.n = now - t.at < 40 ? t.n + 1 : 1; t.at = now; temper.set(o, t);
      change(o, other, -0.1 - 0.12 * (1 - nature(o).patience));
      const limit = nature(o).patience > 0.75 ? 4 : 3;
      if (t.n >= limit) { t.n = 0; setTimeout(() => app.npc?.leave?.(o, other?.position ?? app.camera.position), 1700); return some(BUMP.enough[up]); }
      return t.n >= 2 ? some(BUMP.second[up]) : null;
    }
    if (topic === 'greet') {
      const first = b.met === 0;
      b.met++;
      if (b.feel < -0.2) return some(GREET.cold[up]);
      if (b.feel > 0.35) return some(GREET.friend[up]);
      return first ? null : some(GREET.known[up]);
    }
    if (topic === 'chat' && Math.random() < 0.45) return some(WORK[who(o).status]?.[up] ?? ['Nice day.']);
    return null;
  }
  // You do something in a conversation; this says what is said, and what comes back.
  function act(me, npc, kind) {
    const a = ACTS[kind], n = nature(npc), up = who(npc).up, b = bond(npc, me), before = b.feel;
    if (kind === 'work') { change(npc, me, a.gain); return { ask: some(a.say[who(me).up]), reply: before < -0.35 ? some(GREET.cold[up]) : some(WORK[who(npc).status][up]), good: before >= -0.35 }; }
    const again = b.last === kind ? 0.35 : 0;                // the same trick twice wears thin
    b.last = kind;
    const chance = clamp(0.3 + 0.55 * n.warmth + 0.4 * before - again + (kind === 'sorry' ? 0.25 * n.patience : 0), 0.05, 0.97), good = Math.random() < chance;
    change(npc, me, good ? a.gain : kind === 'sorry' ? 0.06 : -0.06);
    if (good && kind === 'sorry') temper.delete(npc);
    return { ask: some(a.say[who(me).up]), reply: some((good ? a.good : a.bad)[up]), good };
  }
  // A stranger on an open world map: no shared history, so it comes down to the words and their upbringing.
  function passer(me, npc, kind) { const a = ACTS[kind], up = who(npc).up, good = Math.random() < 0.72; return { ask: some(a.say[who(me).up]), reply: kind === 'work' ? some(WORK[who(npc).status][up]) : some((good ? a.good : a.bad)[up]), good }; }
  // Others nearby turn their heads when something happens.
  function witness(o, at) {
    for (const x of world.children) if (isPerson(x) && x !== o && x !== app.possessed && x.position.distanceTo(o.position) < 5) { app.humans?.setLook?.(x, at); setTimeout(() => { if (x.parent === world) app.humans?.setLook?.(x, null); }, 1600 + Math.random() * 1200); }
  }

  /* ---------------------------------------------------------------- panel */

  const box = document.createElement('div');
  box.id = 'bondBox';
  $('#lifeBox').append(box);
  let shown = 0;
  function draw() {
    const o = state.selected;
    if (!isPerson(o)) return;
    const list = Object.entries(o.userData.mind?.bonds ?? {}).map(([id, b]) => [id === 'visitor' ? 'You' : (() => { const x = app.byId(+id); return isPerson(x) ? who(x).name : null; })(), b]).filter(([n]) => n).sort((x, y) => Math.abs(y[1].feel) - Math.abs(x[1].feel)).slice(0, 4), n = nature(o);
    const row = (name, text, v) => { const d = document.createElement('div'); d.className = 'bond'; const a = document.createElement('span'), i = document.createElement('i'), m = document.createElement('em'), s = document.createElement('small'); a.textContent = name; m.style.width = `${Math.abs(v) * 50}%`; m.style.left = v < 0 ? `${50 - Math.abs(v) * 50}%` : '50%'; if (v < 0) m.className = 'bad'; i.append(m); s.textContent = text; d.append(a, i, s); return d; };
    box.replaceChildren(Object.assign(document.createElement('p'), { className: 'note', textContent: `${n.warmth > 0.68 ? 'Warm' : n.warmth < 0.45 ? 'Reserved' : 'Even'}, ${n.patience > 0.7 ? 'patient' : n.patience < 0.42 ? 'short-tempered' : 'fair-minded'}${n.bold > 0.65 ? ' and bold' : ''}.` }), ...list.map(([name, b]) => row(name, word(b.feel), b.feel)));
  }
  app.refreshHooks.push(draw);
  app.frameHooks.push(() => { if (++shown % 45 === 0 && isPerson(state.selected)) draw(); });

  app.society = { STATUS, VOICES, line, act, passer, met, mate, pace, live, steer, witness, feels, nature, change };
}
