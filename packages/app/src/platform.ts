// This build's platform (chosen by package export conditions), typed by its contract.
import { platform as current } from '@monktv/platform';
import type { Platform } from '@monktv/platform/types';

export const platform: Platform = current;
export { Root, Gradient, Picture } from '@monktv/platform';
