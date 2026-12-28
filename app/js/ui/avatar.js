import { h } from '../util/dom.js';

export function userAvatar(parent, thumb, label) {
  const avatar = h('div', 'user-avatar', parent);
  avatar.setAttribute('aria-hidden', 'true');
  avatar.textContent = Array.from(label || '?')[0].toUpperCase();
  if (!thumb) return;
  const img = h('img');
  img.alt = '';
  img.onload = () => { avatar.textContent = ''; avatar.appendChild(img); };
  img.src = thumb;
}
