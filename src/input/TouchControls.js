import { getActivePlayersInfo, t } from '../i18n/i18n.js';
import './touch-controls.css';

export function supportsTouch() {
  return navigator.maxTouchPoints > 0 || window.matchMedia('(any-pointer: coarse)').matches;
}

export class TouchControls {
  constructor({ mode, onResize, onMenu, onRestart, onUndo }) {
    this.onResize = onResize;
    this.players = [1, 2].map(() => ({
      left: new Set(), right: new Set(), jump: new Set(), jumpQueued: false
    }));
    this.buttons = [];
    this.labels = [];
    this.panel = document.createElement('section');
    this.panel.className = 'touch-controls';

    const toolbar = document.createElement('div');
    toolbar.className = 'touch-toolbar';
    for (const [key, callback] of [
      ['touchUndo', onUndo], ['touchRestart', onRestart], ['touchMenu', onMenu]
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.addEventListener('click', callback);
      this.labels.push(() => { button.textContent = t(key); });
      toolbar.appendChild(button);
    }
    this.panel.appendChild(toolbar);

    const groups = document.createElement('div');
    groups.className = `touch-players${mode === '1p' ? ' touch-single' : ''}`;
    const { p1Name, p2Name } = getActivePlayersInfo();
    for (const [index, name] of [p1Name, p2Name].entries()) {
      if (index === 1 && mode === '1p') break;
      const group = document.createElement('div');
      group.className = 'touch-player';
      const label = document.createElement('div');
      label.className = 'touch-player-name';
      this.labels.push(() => {
        label.textContent = t('touchPlayer', { id: index + 1, name });
      });
      group.appendChild(label);
      const row = document.createElement('div');
      row.className = 'touch-buttons';
      for (const [action, symbol, key] of [
        ['left', '←', 'touchLeft'], ['right', '→', 'touchRight'], ['jump', '↑', 'touchJump']
      ]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `touch-${action}`;
        button.textContent = symbol;
        this.labels.push(() => {
          button.setAttribute('aria-label', `${name}: ${t(key)}`);
        });
        const state = this.players[index];
        const press = (id) => {
          if (state[action].has(id)) return;
          if (action === 'jump' && state.jump.size === 0) state.jumpQueued = true;
          state[action].add(id);
          button.classList.add('is-held');
        };
        const release = (id) => {
          state[action].delete(id);
          if (state[action].size === 0) button.classList.remove('is-held');
        };
        button.addEventListener('pointerdown', (event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          button.setPointerCapture(event.pointerId);
          press(event.pointerId);
        });
        for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
          button.addEventListener(eventName, (event) => release(event.pointerId));
        }
        button.addEventListener('keydown', (event) => {
          if (event.key !== ' ' && event.key !== 'Enter') return;
          event.preventDefault();
          press('keyboard');
        });
        button.addEventListener('keyup', () => release('keyboard'));
        button.addEventListener('blur', () => release('keyboard'));
        this.buttons.push(button);
        row.appendChild(button);
      }
      group.appendChild(row);
      groups.appendChild(group);
    }
    this.panel.appendChild(groups);
    this.updateLabels = () => {
      this.panel.setAttribute('aria-label', t('touchControls'));
      this.labels.forEach((update) => update());
    };
    this.reset = () => {
      this.players.forEach((state) => {
        state.left.clear();
        state.right.clear();
        state.jump.clear();
        state.jumpQueued = false;
      });
      this.buttons.forEach((button) => button.classList.remove('is-held'));
    };
    this.onVisibility = () => {
      if (document.hidden) this.reset();
    };
    this.updateLabels();
    document.addEventListener('languagechange', this.updateLabels);
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('blur', this.reset);
    document.body.appendChild(this.panel);
    this.onResize();
  }

  readFrame() {
    return this.players.map((state) => {
      const input = {
        left: state.left.size > 0,
        right: state.right.size > 0,
        jump: state.jumpQueued
      };
      state.jumpQueued = false;
      return input;
    });
  }

  destroy() {
    this.reset();
    document.removeEventListener('languagechange', this.updateLabels);
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('blur', this.reset);
    this.panel.remove();
    this.onResize();
  }
}
