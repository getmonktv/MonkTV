// Settings > Groups: hide, rename, reorder and lock the provider categories.
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { GroupPrefs, MediaKind, SourceId } from '../../../contracts';
import { Button, Choice, FocusGroup, Label, Panel, Para, Row, TextField } from '../../../features/settings/controls';
import { strings } from '../../../features/settings/strings';
import { useSyncStatus } from '../../../hooks/feeds';
import { useServices } from '../../../services';
import { categoryList } from '../../../settings/categories';

const PAGE = 20; // focusables registered at once stay bounded on TV
const KINDS: readonly MediaKind[] = ['live', 'movie', 'series'];

export function GroupsSection(p: { unlocked: boolean }) {
  const { data, locale } = useServices();
  useSyncStatus(data);                                    // the source can change while this is open
  const source = data.activeSource();
  return source ? <Groups key={source} source={source} unlocked={p.unlocked} /> : <Para tone="dim">{strings[locale].noActiveSource}</Para>;
}

/** The groups of one source. Keyed by it: the choices of one are never saved for another. */
function Groups(p: { source: SourceId; unlocked: boolean }) {
  const { source } = p;
  const { data, locale } = useServices();
  const s = strings[locale];
  const [kind, setKind] = useState<MediaKind>('live');
  const [page, setPage] = useState(0);
  const [renaming, setRenaming] = useState<string | undefined>();
  const [draft, setDraft] = useState('');
  const [prefs, setPrefs] = useState<GroupPrefs>(() => data.user.groups(source));
  useEffect(() => { setPrefs(data.user.groups(source)); }, [data, source]);
  const sec = data.section(source, kind);
  const cats = sec ? categoryList(sec.categories, prefs) : [];
  const pages = Math.max(1, Math.ceil(cats.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const update = (next: GroupPrefs) => { setPrefs(next); void data.user.setGroups(source, next); };
  const toggleIn = (list: readonly string[], rid: string) => (list.indexOf(rid) >= 0 ? list.filter((x) => x !== rid) : [...list, rid]);
  const move = (i: number, delta: number) => {
    const j = i + delta;
    if (j < 0 || j >= cats.length) return;
    const order = cats.map((x) => x.c.rid);
    const t = order[i]!; order[i] = order[j]!; order[j] = t;
    update({ ...prefs, order });
  };
  const pinSet = data.user.pin.isSet();
  const kindName = (k: MediaKind) => (k === 'live' ? s.kindLive : k === 'movie' ? s.kindMovie : s.kindSeries);
  return (
    <FocusGroup testID="settings-groups">
      <Choice testID="groups-kind" label={s.groupsKind} value={kind} options={KINDS} display={(k) => kindName(k as MediaKind)} onChange={(k) => { setKind(k as MediaKind); setPage(0); }} />
      {!pinSet ? <Para tone="dim">{s.pinNeeded}</Para> : null}
      {cats.slice(cur * PAGE, cur * PAGE + PAGE).map(({ c, i: cat, name: shown }, k) => {
        const i = cur * PAGE + k;
        const hidden = prefs.hidden.indexOf(c.rid) >= 0, locked = prefs.locked.indexOf(c.rid) >= 0;
        // Until the PIN is entered here, the name of a locked or adult group is not shown, nor put in the rename field.
        const masked = !p.unlocked && (locked || !!c.adult);
        const name = masked ? s.lockedGroup : shown;
        const tags = [hidden ? s.hidden : '', locked ? s.locked : ''].filter(Boolean).join(', ');
        return (
          <Panel key={cat} testID={`group-${c.rid}`}>
            <Label>{tags ? `${name} (${tags})` : name}</Label>
            {renaming === c.rid && !masked ? (
              <View>
                <TextField testID={`group-${c.rid}-name`} label={s.rename} value={draft} onChangeText={setDraft} />
                <Row>
                  <Button testID={`group-${c.rid}-name-save`} label={s.save} onPress={() => {
                    const renamed: Record<string, string> = { ...prefs.renamed };
                    const v = draft.trim();
                    if (v && v !== c.name) renamed[c.rid] = v; else delete renamed[c.rid];
                    update({ ...prefs, renamed }); setRenaming(undefined);
                  }} />
                  <Button label={s.cancel} onPress={() => setRenaming(undefined)} />
                </Row>
              </View>
            ) : (
              <Row>
                <Button small testID={`group-${c.rid}-hide`} label={hidden ? s.show : s.hide} onPress={() => update({ ...prefs, hidden: toggleIn(prefs.hidden, c.rid) })} />
                <Button small testID={`group-${c.rid}-lock`} label={locked ? s.unlock : s.lock} disabled={!pinSet || (locked && !p.unlocked)}
                  onPress={() => update({ ...prefs, locked: toggleIn(prefs.locked, c.rid) })} />
                <Button small testID={`group-${c.rid}-rename`} label={s.rename} disabled={masked} onPress={() => { setDraft(name); setRenaming(c.rid); }} />
                <Button small testID={`group-${c.rid}-up`} label={s.moveUp} disabled={i === 0} onPress={() => move(i, -1)} />
                <Button small testID={`group-${c.rid}-down`} label={s.moveDown} disabled={i === cats.length - 1} onPress={() => move(i, 1)} />
              </Row>
            )}
          </Panel>
        );
      })}
      {pages > 1 ? (
        <Row>
          <Button testID="groups-prev" label="‹" disabled={cur === 0} onPress={() => setPage(cur - 1)} />
          <Label>{`${cur + 1} / ${pages}`}</Label>
          <Button testID="groups-next" label="›" disabled={cur >= pages - 1} onPress={() => setPage(cur + 1)} />
        </Row>
      ) : null}
    </FocusGroup>
  );
}
