/** Sale celebration: coins fly from the flask to the cash counter, "+EUR" floats up. */
export function coinBurst(from: { x: number; y: number }, target: HTMLElement, amount: number) {
  const to = target.getBoundingClientRect();
  const tx = to.left + to.width / 2, ty = to.top + to.height / 2;
  const n = Math.max(6, Math.min(24, Math.round(Math.abs(amount) / 4)));
  for (let k = 0; k < n; k++) {
    const c = document.createElement('div');
    c.className = 'coin';
    c.textContent = '€';
    c.style.left = `${from.x}px`; c.style.top = `${from.y}px`;
    document.body.appendChild(c);
    const sx = (Math.random() - 0.5) * 140, sy = -40 - Math.random() * 90;
    const anim = c.animate([
      { transform: 'translate(-50%,-50%) scale(0.4)', opacity: 0 },
      { transform: `translate(calc(-50% + ${sx}px), calc(-50% + ${sy}px)) scale(1.1)`, opacity: 1, offset: 0.3 },
      { transform: `translate(calc(-50% + ${tx - from.x}px), calc(-50% + ${ty - from.y}px)) scale(0.6)`, opacity: 0.9 },
    ], { duration: 900 + Math.random() * 300, delay: k * 35, easing: 'cubic-bezier(.3,.1,.4,1)', fill: 'both' });
    anim.onfinish = () => {
      c.remove();
      target.classList.remove('bump'); void target.offsetWidth; target.classList.add('bump');
    };
  }
  const t = document.createElement('div');
  t.className = 'gain' + (amount < 0 ? ' loss' : '');
  t.textContent = `${amount < 0 ? '−' : '+'}€${Math.abs(amount).toFixed(0)}`;
  t.style.left = `${from.x}px`; t.style.top = `${from.y}px`;
  document.body.appendChild(t);
  t.animate([
    { transform: 'translate(-50%,-50%) scale(0.6)', opacity: 0 },
    { transform: 'translate(-50%,-120%) scale(1.3)', opacity: 1, offset: 0.25 },
    { transform: 'translate(-50%,-320%) scale(1)', opacity: 0 },
  ], { duration: 1800, easing: 'ease-out' }).onfinish = () => t.remove();
}
