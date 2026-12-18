const LIMITS = { startup: 3000, decision: 1000 };

function axis(value) {
  return Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
}

export class ScriptBot {
  constructor(entry, { map, seed }) {
    this.name = entry.name;
    this.pending = null;
    const strategy = URL.createObjectURL(new Blob([entry.source], { type: "text/javascript" }));
    const runner = URL.createObjectURL(new Blob([`
      import decide from ${JSON.stringify(strategy)};
      if (typeof decide !== "function") throw new Error("请用 export default 导出策略函数");
      let map, seed;
      self.onmessage = ({ data }) => {
        if (data.init) {
          ({ map, seed } = data.init);
          self.postMessage({ ready: true });
          return;
        }
        try {
          // Keep a private snapshot per decision, as with the rest of the input.
          const action = decide({ ...data, seed, map: {
            ...map, walls: map.walls.map(wall => wall.slice()), exits: map.exits.map(list => list.slice()),
          } });
          if (action === null || typeof action !== "object" || typeof action.then === "function") {
            throw new Error("策略须同步返回一个动作对象");
          }
          self.postMessage({ action });
        } catch (error) {
          self.postMessage({ error: String(error.message ?? error) });
        }
      };
    `], { type: "text/javascript" }));
    this.urls = [strategy, runner];
    try {
      this.worker = new Worker(runner, { type: "module" });
    } catch (error) {
      this.dispose();
      throw error;
    }
    this.worker.onmessage = ({ data }) => {
      this.settle(data?.error ? new Error(data.error) : null, data);
    };
    this.worker.onerror = (event) => {
      event.preventDefault();
      this.settle(new Error(event.message || "无法加载策略。请检查语法和默认导出。"));
    };
    this.started = this.wait(LIMITS.startup);
    this.worker.postMessage({ init: { map, seed } });
  }

  wait(milliseconds) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.settle(new Error("策略运行超时")), milliseconds);
      this.pending = { timer, resolve, reject };
    });
  }

  settle(error, value) {
    if (!this.pending) return;
    const { timer, resolve, reject } = this.pending;
    this.pending = null;
    clearTimeout(timer);
    if (error) reject(new Error(`${this.name}：${error.message}`));
    else resolve(value);
  }

  async decide(context) {
    const response = this.wait(LIMITS.decision);
    this.worker.postMessage(context);
    const { action = {} } = await response;
    return {
      x: axis(action.x),
      y: axis(action.y),
      turn: axis(action.turn),
      autoAim: action.autoAim === true,
      fire: action.fire === true,
      usePowerup: typeof action.usePowerup === "boolean" ? action.usePowerup : undefined,
      detonate: action.detonate === true,
    };
  }

  dispose() {
    this.worker?.terminate();
    this.settle(new Error("已停止"));
    for (const url of this.urls) URL.revokeObjectURL(url);
  }
}
