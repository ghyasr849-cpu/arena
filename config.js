// Network config. The game tries Supabase Realtime first when url/anonKey are set,
// and falls back automatically to a public MQTT broker (no signup needed).
window.NETCFG = {
  room: "sahat-arena-1",
  supabase: {
    url: "",      // e.g. "https://abcdefgh.supabase.co"
    anonKey: ""   // project anon/public key
  },
  mqtt: {
    url: "wss://broker.emqx.io:8084/mqtt",
    topic: "sahat-arena-7f3d2/room1"
  }
};
