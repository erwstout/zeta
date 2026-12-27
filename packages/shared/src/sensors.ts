/**
 * The connection to the MQTT broker Home Assistant reads from. `off`: sensors
 * are off and removed (or there is no broker to connect to).
 */
export type SensorsConnection = "off" | "connecting" | "connected" | "failed";

/** Sensors in Home Assistant, from Settings. */
export interface SensorsStatus {
  enabled: boolean;
  /** Turned off, but not gone from Home Assistant yet: the broker has to be there for that. */
  removing: boolean;
  /** The server knows a broker to send to. Without one, sensors can't be turned on. */
  available: boolean;
  /** Running as a Home Assistant app, where the broker comes from the Mosquitto app. Otherwise from ZETA_MQTT_URL. */
  homeAssistant: boolean;
  connection: SensorsConnection;
  /** Why it isn't connected, when `failed`. */
  error: string | null;
}
