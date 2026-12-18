const controls = {
  KeyW: "up", ArrowUp: "up", KeyS: "down", ArrowDown: "down",
  KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right",
  KeyQ: "turnLeft", KeyE: "turnRight",
  Space: "fire", KeyF: "usePowerup", KeyR: "detonate",
};

const actions = ["fire", "usePowerup", "detonate"];
const zero = { x: 0, y: 0 };

function bindStick(element, isPlaying) {
  let pointer = null;
  let vector = zero;

  function position(event) {
    const rect = element.getBoundingClientRect();
    const radius = rect.width / 2;
    const x = (event.clientX - rect.left - radius) / radius;
    const y = (event.clientY - rect.top - radius) / radius;
    const length = Math.hypot(x, y);
    const strength = Math.min(1, Math.max(0, (length - 0.12) / 0.76));
    vector = length ? { x: x * strength / length, y: y * strength / length } : zero;
    element.style.setProperty("--stick-x", `${vector.x * radius * 0.55}px`);
    element.style.setProperty("--stick-y", `${vector.y * radius * 0.55}px`);
  }

  function reset() {
    const captured = pointer;
    pointer = null;
    vector = zero;
    element.style.removeProperty("--stick-x");
    element.style.removeProperty("--stick-y");
    if (captured !== null && element.hasPointerCapture(captured)) {
      element.releasePointerCapture(captured);
    }
  }

  element.addEventListener("pointerdown", event => {
    if (!isPlaying() || pointer !== null || event.button !== 0) return;
    event.preventDefault();
    pointer = event.pointerId;
    element.setPointerCapture(pointer);
    position(event);
  });
  element.addEventListener("pointermove", event => {
    if (event.pointerId === pointer) position(event);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    element.addEventListener(type, event => {
      if (event.pointerId === pointer) reset();
    });
  }
  return { read: () => vector, reset };
}

export function createHumanControls(panel) {
  let playing = false;
  const keys = new Set();
  const queued = new Set();
  const buttons = new Map();
  const move = bindStick(panel.querySelector("#move-stick"), () => playing);
  const aim = bindStick(panel.querySelector("#aim-stick"), () => playing);

  for (const action of actions) {
    const button = panel.querySelector(`[data-action="${action}"]`);
    const pointers = new Set();
    buttons.set(action, { button, pointers });
    button.addEventListener("pointerdown", event => {
      if (!playing || event.button !== 0) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      pointers.add(event.pointerId);
      button.dataset.held = "";
      queued.add(action);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      button.addEventListener(type, event => {
        pointers.delete(event.pointerId);
        if (!pointers.size) delete button.dataset.held;
      });
    }
    button.addEventListener("click", event => {
      if (playing && event.detail === 0) queued.add(action);
    });
  }

  function clear() {
    move.reset();
    aim.reset();
    keys.clear();
    queued.clear();
    for (const { button, pointers } of buttons.values()) {
      for (const id of pointers) {
        if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
      }
      pointers.clear();
      delete button.dataset.held;
    }
  }

  window.addEventListener("blur", clear);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clear();
  });
  window.addEventListener("keydown", event => {
    const input = controls[event.code];
    if (!playing || !input || event.metaKey || event.ctrlKey || event.altKey ||
        event.target.closest?.("input, textarea, select, [contenteditable]")) return;
    event.preventDefault();
    keys.add(event.code);
    if (!event.repeat && buttons.has(input)) queued.add(input);
  });
  window.addEventListener("keyup", event => {
    if (keys.delete(event.code)) event.preventDefault();
  });

  return {
    setPlaying(value) {
      if (playing === value) return;
      playing = value;
      if (!playing) clear();
      for (const { button } of buttons.values()) button.disabled = !playing;
    },
    read(me) {
      const held = new Set([...keys].map(code => controls[code]));
      const actionDown = action => held.has(action) || queued.has(action) || buttons.get(action).pointers.size > 0;
      let { x, y } = move.read();
      if (x === 0 && y === 0) {
        x = Number(held.has("right")) - Number(held.has("left"));
        y = Number(held.has("down")) - Number(held.has("up"));
      }
      const direction = aim.read();
      const pointing = Math.hypot(direction.x, direction.y) >= 0.15;
      const angle = Math.atan2(direction.y, direction.x) - me.angle;
      const error = Math.atan2(Math.sin(angle), Math.cos(angle));
      const keyboardTurn = Number(held.has("turnRight")) - Number(held.has("turnLeft"));
      const turn = keyboardTurn || (pointing ? Math.max(-1, Math.min(1, error * 0.85)) : 0);
      const input = {
        x, y, turn,
        autoAim: !pointing && !keyboardTurn,
        fire: actionDown("fire") || (pointing && Math.abs(error) <= 0.17),
        usePowerup: actionDown("usePowerup"),
        detonate: actionDown("detonate"),
      };
      queued.clear();
      return input;
    },
  };
}
