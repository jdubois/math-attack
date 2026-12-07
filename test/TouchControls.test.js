import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { supportsTouch, TouchControls } from '../src/input/TouchControls.js';
import { setLang, togglePlayersSwapped } from '../src/i18n/i18n.js';
import { GameScene } from '../src/scenes/GameScene.js';

vi.mock('phaser', () => ({
  default: {
    Scene: class {},
    Input: { Keyboard: { JustDown: (key) => {
      const pressed = key.justDown;
      key.justDown = false;
      return pressed;
    } } }
  }
}));
vi.mock('../src/audio/SoundEffects.js', () => ({
  soundFX: { playJump: vi.fn() }
}));

class Element extends EventTarget {
  children = [];
  attributes = {};
  heldClasses = new Set();
  classList = {
    add: (name) => this.heldClasses.add(name),
    remove: (name) => this.heldClasses.delete(name)
  };
  setPointerCapture = vi.fn();
  setAttribute(key, value) { this.attributes[key] = value; }
  appendChild(child) { this.children.push(child); child.parent = this; }
  remove() { this.parent.children = this.parent.children.filter((child) => child !== this); }
}

let controls;
let callbacks;

function pointer(button, type, pointerId = 1) {
  const event = new Event(type, { cancelable: true });
  Object.assign(event, { pointerId, button: 0 });
  button.dispatchEvent(event);
}

function create(mode = '1p') {
  controls = new TouchControls({ mode, ...callbacks });
  return controls;
}

beforeEach(() => {
  vi.stubGlobal('navigator', { maxTouchPoints: 5 });
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    matchMedia: () => ({ matches: false })
  }));
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    createElement: () => new Element(),
    body: new Element(),
    hidden: false
  }));
  callbacks = {
    onResize: vi.fn(), onMenu: vi.fn(), onRestart: vi.fn(), onUndo: vi.fn()
  };
  setLang('en');
});

afterEach(() => {
  controls?.destroy();
  controls = null;
  vi.unstubAllGlobals();
});

describe('touch gameplay controls', () => {
  it('detects touch capability without depending on viewport size', () => {
    expect(supportsTouch()).toBe(true);
    navigator.maxTouchPoints = 0;
    expect(supportsTouch()).toBe(false);
    window.matchMedia = () => ({ matches: true });
    expect(supportsTouch()).toBe(true);
  });

  it('holds movement while jumping and requires a fresh press for a double jump', () => {
    create();
    const [left, , jump] = controls.buttons;
    pointer(left, 'pointerdown', 1);
    pointer(jump, 'pointerdown', 2);
    expect(controls.readFrame()[0]).toEqual({ left: true, right: false, jump: true });
    expect(controls.readFrame()[0]).toEqual({ left: true, right: false, jump: false });
    pointer(jump, 'pointerup', 2);
    pointer(jump, 'pointerdown', 2);
    expect(controls.readFrame()[0].jump).toBe(true);
    pointer(left, 'pointerup', 1);
    expect(controls.readFrame()[0].left).toBe(false);
    expect(left.setPointerCapture).toHaveBeenCalledWith(1);
  });

  it('tracks fingers independently and clears cancelled or lost captures', () => {
    create('2p-coop');
    const [left, , jump, , p2Right, p2Jump] = controls.buttons;
    pointer(left, 'pointerdown', 1);
    pointer(left, 'pointerdown', 2);
    pointer(left, 'pointercancel', 1);
    pointer(jump, 'pointerdown', 3);
    pointer(p2Right, 'pointerdown', 4);
    pointer(p2Jump, 'pointerdown', 5);
    expect(controls.readFrame()).toEqual([
      { left: true, right: false, jump: true },
      { left: false, right: true, jump: true }
    ]);
    pointer(left, 'lostpointercapture', 2);
    expect(controls.readFrame()[0].left).toBe(false);
    expect(controls.readFrame()[1].right).toBe(true);
  });

  it('clears held and queued input on interruption and removes the panel on shutdown', () => {
    create();
    pointer(controls.buttons[0], 'pointerdown');
    pointer(controls.buttons[2], 'pointerdown', 2);
    window.dispatchEvent(new Event('blur'));
    expect(controls.readFrame()[0]).toEqual({ left: false, right: false, jump: false });
    pointer(controls.buttons[0], 'pointerdown');
    document.hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(controls.readFrame()[0].left).toBe(false);
    controls.destroy();
    controls = null;
    expect(document.body.children).toHaveLength(0);
    expect(callbacks.onResize).toHaveBeenCalledTimes(2);
    create();
    expect(document.body.children).toHaveLength(1);
  });

  it('labels both players correctly after swapping, updates language, and exposes actions', () => {
    togglePlayersSwapped();
    create('2p-versus');
    togglePlayersSwapped();
    expect(controls.buttons).toHaveLength(6);
    expect(controls.buttons[0].attributes['aria-label']).toBe('Alice: Move left');
    expect(controls.buttons[5].attributes['aria-label']).toBe('Ben: Jump');
    setLang('fr');
    expect(controls.buttons[5].attributes['aria-label']).toBe('Ben: Sauter');
    const toolbar = controls.panel.children[0];
    expect(toolbar.children[0].textContent).toBe('Annuler');
    toolbar.children.forEach((button) => button.dispatchEvent(new Event('click')));
    expect(callbacks.onUndo).toHaveBeenCalledOnce();
    expect(callbacks.onRestart).toHaveBeenCalledOnce();
    expect(callbacks.onMenu).toHaveBeenCalledOnce();
  });

  it('feeds touch movement and edge-triggered double jumps into the existing player loop', () => {
    create('2p-coop');
    const scene = new GameScene();
    scene.gameMode = '2p-coop';
    scene.touchControls = controls;
    scene.keys = Object.fromEntries([
      'p1Left', 'p1Right', 'p1Jump', 'p1JumpAlt',
      'p2LeftQ', 'p2LeftA', 'p2Right', 'p2JumpZ', 'p2JumpW'
    ].map((key) => [key, { isDown: false, justDown: false }]));
    scene.slimesGroup = { getChildren: () => [] };
    scene._burstParticles = vi.fn();
    scene.players = [1, 2].map((id) => ({
      x: 480, y: 400,
      body: { blocked: { down: true }, touching: { down: false }, velocity: { x: 0 } },
      playerData: {
        id, prefix: 'p1', coyoteUntil: 0, jumpsUsed: 0, cryingUntil: 0,
        badgeContainer: { setPosition: vi.fn() }
      },
      setVelocityX: vi.fn(), setVelocityY: vi.fn(),
      setTexture: vi.fn(), setFlipX: vi.fn()
    }));
    pointer(controls.buttons[1], 'pointerdown', 1);
    pointer(controls.buttons[2], 'pointerdown', 2);
    pointer(controls.buttons[3], 'pointerdown', 3);
    pointer(controls.buttons[5], 'pointerdown', 4);
    scene.update(1000);
    expect(scene.players[0].setVelocityX).toHaveBeenLastCalledWith(250);
    expect(scene.players[1].setVelocityX).toHaveBeenLastCalledWith(-250);
    scene.players.forEach((player) => { player.body.blocked.down = false; });
    scene.update(1016);
    expect(scene.players[0].setVelocityY).toHaveBeenCalledTimes(1);
    pointer(controls.buttons[2], 'pointerup', 2);
    pointer(controls.buttons[2], 'pointerdown', 2);
    scene.update(1032);
    expect(scene.players[0].setVelocityY).toHaveBeenCalledTimes(2);
    expect(scene.players[0].playerData.jumpsUsed).toBe(2);
    expect(scene.players[1].setVelocityY).toHaveBeenCalledTimes(1);
    pointer(controls.buttons[2], 'pointerup', 2);
    pointer(controls.buttons[2], 'pointerdown', 2);
    scene.update(1048);
    expect(scene.players[0].setVelocityY).toHaveBeenCalledTimes(2);
    controls.reset();
    scene.keys.p1Left.isDown = true;
    scene.keys.p2JumpW.justDown = true;
    scene.update(1064);
    expect(scene.players[0].setVelocityX).toHaveBeenLastCalledWith(-250);
    expect(scene.players[1].setVelocityY).toHaveBeenCalledTimes(2);
  });
});
