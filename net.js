// Tiny realtime transport: Supabase Realtime broadcast, with MQTT fallback.
(function () {
  class SupaNet {
    constructor(cfg, room, onMsg) {
      this.cfg = cfg; this.room = room; this.onMsg = onMsg; this.ok = false;
    }
    connect() {
      return new Promise((resolve, reject) => {
        try {
          this.client = window.supabase.createClient(this.cfg.url, this.cfg.anonKey);
          this.ch = this.client.channel("room:" + this.room, { config: { broadcast: { self: false } } });
          this.ch.on("broadcast", { event: "m" }, (e) => { try { this.onMsg(e.payload); } catch (_) {} });
          const timer = setTimeout(() => reject(new Error("supabase subscribe timeout")), 10000);
          this.ch.subscribe((st) => {
            if (st === "SUBSCRIBED") { clearTimeout(timer); this.ok = true; resolve("supabase"); }
            if (st === "CHANNEL_ERROR" || st === "TIMED_OUT") { clearTimeout(timer); reject(new Error("supabase " + st)); }
          });
        } catch (e) { reject(e); }
      });
    }
    send(obj) { if (this.ok) this.ch.send({ type: "broadcast", event: "m", payload: obj }); }
    close() { try { this.client && this.client.removeChannel(this.ch); } catch (_) {} }
  }

  class MqttNet {
    constructor(cfg, room, onMsg) {
      this.cfg = cfg; this.onMsg = onMsg; this.ok = false;
      this.topic = cfg.topic;
      this.id = null;
    }
    connect(id) {
      this.id = id;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("mqtt timeout")), 10000);
        try {
          this.c = window.mqtt.connect(this.cfg.url, {
            keepalive: 20, reconnectPeriod: 2000, connectTimeout: 9000,
            will: { topic: this.topic, payload: JSON.stringify({ t: "leave", id: this.id }), qos: 0 }
          });
          this.c.on("connect", () => {
            this.c.subscribe(this.topic, (err) => {
              clearTimeout(timer);
              if (err) reject(err); else { this.ok = true; resolve("mqtt"); }
            });
          });
          this.c.on("message", (topic, payload) => {
            try {
              const m = JSON.parse(payload.toString());
              if (m && m.id !== this.id) this.onMsg(m);
            } catch (_) {}
          });
          this.c.on("error", () => {});
        } catch (e) { clearTimeout(timer); reject(e); }
      });
    }
    send(obj) { if (this.ok) this.c.publish(this.topic, JSON.stringify(obj), { qos: 0 }); }
    close() { try { this.c && this.c.end(true); } catch (_) {} }
  }

  window.Net = {
    // Returns { backend } and wires onMsg. Tries Supabase when configured, else MQTT.
    async connect(room, id, onMsg, onStatus) {
      const cfg = window.NETCFG || {};
      if (cfg.supabase && cfg.supabase.url && cfg.supabase.anonKey) {
        try {
          const s = new SupaNet(cfg.supabase, room, onMsg);
          const b = await s.connect();
          return { net: s, backend: b };
        } catch (e) {
          onStatus && onStatus("supabase-failed", e);
        }
      }
      const m = new MqttNet(cfg.mqtt, room, onMsg);
      const b = await m.connect(id);
      return { net: m, backend: b };
    }
  };
})();
