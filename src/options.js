// Mute, volume and reduced motion. The same controls appear on the start and
// paused screens, copied from the template in index.html.
import { store } from './save.js';

export function addOptions(save, { art, sound, text }) {
  const device = matchMedia('(prefers-reduced-motion: reduce)');
  const reducedMotion = () => save.reducedMotion ?? device.matches;

  const template = document.querySelector('#options');
  const copies = [...document.querySelectorAll('.options')].map((box) => {
    box.append(template.content.cloneNode(true));
    return {
      mute: box.querySelector('.mute'),
      volume: box.querySelector('.volume input'),
      volumeName: box.querySelector('.volume span'),
      motion: box.querySelector('.motion'),
    };
  });

  function apply() {
    sound.setMuted(save.muted);
    sound.setVolume(save.volume / 100);
    art.setReducedMotion(reducedMotion());
    for (const { mute, volume, motion } of copies) {
      mute.setAttribute('aria-pressed', save.muted);
      volume.value = save.volume;
      motion.setAttribute('aria-pressed', reducedMotion());
    }
  }

  function change(values) {
    Object.assign(save, values);
    store(save);
    apply();
  }

  for (const { mute, volume, volumeName, motion } of copies) {
    mute.textContent = text.mute;
    volumeName.textContent = text.volume;
    motion.textContent = text.reducedMotion;
    mute.addEventListener('click', () => change({ muted: !save.muted }));
    volume.addEventListener('input', () => change({ volume: Number(volume.value) }));
    motion.addEventListener('click', () => change({ reducedMotion: !reducedMotion() }));
  }
  device.addEventListener('change', apply);
  apply();
}
