export const campaign =
  new URLSearchParams(location.search).get("level") !== "bridges";
export const initial = campaign
  ? { yaw: -2, pitch: 0.3, radius: 15 }
  : { yaw: 0, pitch: 0.415, radius: 5.55 };
