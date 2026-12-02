// Settings › Home: Home's rows in the user's order (built-in ones and the user's own), and the page that makes a row.
// Ordering, editing and the row form's choices come with the Home rows work; this lists the rows as Home shows them.
import type { ReactElement } from 'react';
import { View } from 'react-native';
import { useLang } from '../../i18n';
import { rowTitle } from '../../i18n/rows';
import { MAX_CUSTOM, orderNames, useCatalog, useSettings } from '../../state';
import { Line, Text, useUi } from '../../ui';
import { strings as homeStrings } from '../home/strings';
import { Page } from './controls';
import type { Go } from './Sources';
import type { SettingsStrings } from './strings';

/** The user's own rows come first in the default order, then the catalog's. */
const OWN_ROWS = ['continue', 'favs'] as const;

/** Every Home row, in the user's order: its id, its name and whether it is one of the user's own. */
export function useHomeRows(): { id: string; name: string; custom: boolean }[] {
  const lang = useLang();
  const catalog = useCatalog();
  const home = useSettings((s) => s.home);
  const h = homeStrings[lang];
  const custom = home.custom ?? [];
  const names = new Map<string, { name: string; custom: boolean }>([
    ['continue', { name: h.continueWatching, custom: false }],
    ['favs', { name: h.favouriteChannels, custom: false }],
  ]);
  for (const r of catalog.rows()) names.set(r.id, { name: rowTitle(r, lang), custom: false });
  for (const c of custom) names.set(c.id, { name: c.name, custom: true });
  const ids = [...OWN_ROWS, ...catalog.rows().map((r) => r.id), ...custom.map((c) => c.id)];
  return orderNames(ids, home.order).map((id) => ({ id, ...names.get(id)! }));
}

/** The Home category: "Add a row", then every row with whether it is built in. */
export function HomeRowsBody({ t, go }: { t: SettingsStrings; go: Go }): ReactElement {
  const u = useUi();
  const catalog = useCatalog();
  const rows = useHomeRows();
  const own = rows.filter((r) => r.custom).length;
  const can = catalog.supports('discover') && own < MAX_CUSTOM;
  return (
    <View testID="settings-home">
      <Line
        icon="plus"
        label={t.addRow}
        {...(can ? {} : { note: catalog.supports('discover') ? t.rowsMax : t.rowsNeedTmdb, dim: true })}
        chevron
        focusKey="settings-home-add"
        testID="settings-home-add"
        onPress={() => {
          if (can) go({ page: 'row' }, 'settings-home-add');
        }}
      />
      <Text variant="caption" tone="ash" style={{ marginVertical: u.stacked ? 10 : u.px(16) }}>
        {t.rowsNote}
      </Text>
      {rows.map((r, i) => (
        <Line
          key={r.id}
          label={r.name}
          value={r.custom ? t.yours : t.builtIn}
          focusKey={`home-row-${i}`}
          testID={`home-row-${i}`}
          onPress={() => undefined}
        />
      ))}
    </View>
  );
}

/** The page that makes a row (`id`: edits that custom row). Full screen, without the menu. */
export function RowForm({ id, t }: { id?: string; t: SettingsStrings }): ReactElement {
  return (
    <Page header={{ title: id ? t.editRowTitle : t.newRow, close: true }} testID="settings-row-form">
      <Text variant="body" tone="ash">
        {t.rowsNote}
      </Text>
    </Page>
  );
}
