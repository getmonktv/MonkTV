// Apple TV builds (EXPO_PUBLIC_TV=1; index.ts loads this file only there) add nothing: no launcher row (the Top Shelf is
// not done), no phone input, no voice search (tvOS has no Speech framework; expo-speech-recognition is iOS only) and no
// photo picker (tvOS has no photo library to pick from; expo-image-picker is iOS only).
export const launcher = undefined;
export const phoneInput = undefined;
export const speech = undefined;
export const pickPhoto = undefined;
