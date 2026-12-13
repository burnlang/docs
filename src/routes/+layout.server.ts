import { guidesNavigation, navigation, specNavigation } from '#lib/server/content.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = () => {
  return { nav: navigation(), guides: guidesNavigation(), spec: specNavigation() };
};
