/**
 * A time from react-native-video, in seconds, or undefined when it is not one. Android reports Media3's C.TIME_UNSET as
 * -9223372036854776 (a raw TS live stream has no duration, and its position is clamped to it), and 1e9 s is 31 years.
 */
export function seconds(value: unknown): number | undefined {
  return typeof value === 'number' && value >= 0 && value < 1e9 ? value : undefined;
}
