const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

export const canAnimate = () => !reducedMotion.matches && !document.hidden &&
  typeof Element.prototype.animate === 'function';

const faces = [[], [5], [1, 9], [3, 5, 7], [1, 3, 7, 9], [1, 3, 5, 7, 9], [1, 3, 4, 6, 7, 9]];
const pips = (value) => faces[value].map((spot) =>
  `<i style="grid-area:${Math.ceil(spot / 3)} / ${(spot - 1) % 3 + 1}"></i>`).join('');

function diceContents([first, second]) {
  const style = first ? 'die' : 'die die-preview';
  return `<div class="${style}" aria-hidden="true">${pips(first || 3)}</div>
    <div class="${style}" aria-hidden="true">${pips(second || 5)}</div>
    ${first ? `<span class="dice-total">${first + second}</span>` : ''}`;
}

function diceLabel([first, second]) {
  return first ? `Xúc xắc: ${first} và ${second}` : 'Chưa tung xúc xắc';
}

export function diceTray(values) {
  return `<div class="dice-tray" role="img" aria-label="${diceLabel(values)}">${diceContents(values)}</div>`;
}

function animate(element, keyframes, duration, easing = 'ease-out') {
  return element.animate(keyframes, { duration, easing }).finished.catch(() => {});
}

export async function tossDice(tray, values, speed) {
  const dice = [...tray.querySelectorAll('.die')];
  const angles = [-9, 10];
  const stages = [
    { faces: [2, 6], y: -14, rotation: 61, flip: 55, duration: 135 },
    { faces: [5, 3], y: -7, rotation: 128, flip: -42, duration: 115 },
    { faces: [4, 1], y: 1, rotation: 184, flip: 33, duration: 100 },
    { faces: values, y: 0, rotation: 360, flip: 0, duration: 145 },
  ];
  const poses = angles.map((angle) => `rotate(${angle}deg)`);
  tray.setAttribute('aria-label', 'Đang tung xúc xắc');
  tray.classList.add('dice-in-motion');
  try {
    for (const stage of stages) {
      if (!canAnimate()) break;
      await Promise.all(dice.map((die, index) => {
        const direction = index ? 1 : -1;
        const pose = `translateY(${stage.y}px) rotate(${angles[index] + stage.rotation * direction}deg) rotateX(${stage.flip * direction}deg)`;
        const from = poses[index];
        poses[index] = pose;
        die.innerHTML = pips(stage.faces[index]);
        die.style.transform = pose;
        return animate(die, [{ transform: from }, { transform: pose }],
          Math.max(45, stage.duration / speed), 'cubic-bezier(.32,.04,.47,1)');
      }));
    }
  } finally {
    tray.classList.remove('dice-in-motion');
    tray.setAttribute('aria-label', diceLabel(values));
    tray.innerHTML = diceContents(values);
  }
}

export async function movePawn(board, tiles, pawn, events, speed, onStep) {
  const original = board.querySelector(`.pawn[data-seat="${pawn.id}"]`);
  const token = document.createElement('span');
  token.className = 'moving-pawn';
  token.style.setProperty('--pawn', pawn.color);
  token.setAttribute('aria-hidden', 'true');
  token.textContent = pawn.id + 1;

  function point(element, yRatio = 0.5) {
    const origin = board.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    return [box.left + box.width / 2 - origin.left - board.clientLeft,
      box.top + box.height * yRatio - origin.top - board.clientTop];
  }

  const pose = ([x, y], lift = 0, scale = 1) =>
    `translate3d(${x}px, ${y - lift}px, 0) translate(-50%, -50%) scale(${scale})`;
  const steps = events.reduce((n, event) => n + (event.type === 'walk' ? Math.abs(event.distance) : 0), 0);
  const stepDuration = Math.max(32, Math.min(112, 2200 / (steps || 1)) / speed);
  let active = tiles[events[0].from];
  let origin = original ? point(original) : point(active, 0.67);
  token.style.transform = pose(origin);
  board.append(token);
  original?.classList.add('pawn-departed');
  active.classList.add('motion-step');

  async function hop(index, transfer) {
    const target = tiles[index];
    const destination = point(target, 0.67);
    token.style.transform = pose(destination);
    const middle = [(origin[0] + destination[0]) / 2, (origin[1] + destination[1]) / 2];
    const frames = transfer ? [
      { transform: pose(origin), opacity: 1 },
      { transform: pose(origin, 2, 0.68), opacity: 0, offset: 0.42 },
      { transform: pose(destination, 3, 0.68), opacity: 0, offset: 0.56 },
      { transform: pose(destination), opacity: 1 },
    ] : [
      { transform: pose(origin) },
      { transform: pose(middle, 5, 1.04), offset: 0.46 },
      { transform: pose(destination) },
    ];
    await animate(token, frames, transfer ? Math.max(120, 295 / speed) : stepDuration, 'linear');
    active.classList.remove('motion-step');
    active = target;
    active.classList.add('motion-step');
    origin = destination;
    onStep(index);
  }

  try {
    for (const event of events) {
      if (!canAnimate()) break;
      if (event.type === 'transfer') {
        await hop(event.to, true);
        continue;
      }
      const direction = Math.sign(event.distance);
      for (let step = 1; step <= Math.abs(event.distance) && canAnimate(); step++) {
        const next = (event.from + step * direction + tiles.length) % tiles.length;
        await hop(next, false);
      }
    }
  } finally {
    token.remove();
    original?.classList.remove('pawn-departed');
    active.classList.remove('motion-step');
  }
}

export function revealConstruction(surface, isHotel, speed = 1) {
  if (!canAnimate() || !surface) return;
  const icon = surface.querySelector('.building-art img:last-child');
  if (!icon) return;
  const duration = Math.max(240, (isHotel ? 590 : 460) / speed);
  const glow = document.createElement('span');
  glow.className = `construction-light${isHotel ? ' hotel-light' : ''}`;
  glow.setAttribute('aria-hidden', 'true');
  surface.append(glow);
  animate(icon, [
    { opacity: 0, translate: `0 ${isHotel ? -12 : -7}px`, scale: '.64' },
    { opacity: 1, translate: '0 1px', scale: '1.09', offset: 0.74 },
    { opacity: 1, translate: '0 0', scale: '1' },
  ], duration, 'cubic-bezier(.2,.55,.34,1)');
  animate(glow, [
    { opacity: 0, scale: '.86' },
    { opacity: isHotel ? 0.9 : 0.7, scale: '1', offset: 0.42 },
    { opacity: 0, scale: '1.04' },
  ], duration + 90).finally(() => glow.remove());
}
