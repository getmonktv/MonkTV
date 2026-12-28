// The user's lists on screen (state/lists.ts): Save, the one action that keeps a title, and what it opens (every list,
// ticked where the title is; a choice adds or takes it off and the picker stays open; New list at the end), the name dialog that makes or renames one, and a list's
// own menu (Rename, Delete) for the Library. Centred dialogs; sheets on phones.
import { dict } from '../i18n/dict';
import { useState, type ReactElement } from 'react';
import type { Title } from '@monktv/catalog';
import { useStrings } from '../i18n';
import { FAVOURITES, lists, useLists, useUser, WATCHLIST, type ListInfo } from '../state';
import { Confirm, Line, MenuOverlay, NameDialog, type IconName } from '../ui';

export const strings = dict('listMenu', {
  addTo: 'Save to',
  keep: 'Save',
  kept: 'Saved',
  watchlist: 'Watchlist',
  favourites: 'Favourites',
  newList: 'New list',
  name: 'Name',
  save: 'Save',
  create: 'Create',
  rename: 'Rename',
  renameTitle: 'Rename the list',
  delete: 'Delete',
  deleteTitle: 'Delete {name}?',
  deleteBody: 'Only the list goes: its titles stay in your other lists.',
});

/** Save, as every title says it: on once a list has it. */
export function useSave(id: string): { icon: IconName; label: string; on: boolean } {
  const t = useStrings(strings);
  const watch = useUser((s) => !!s.entries[id]?.fav);
  const listed = useLists((s) => s.lists.some((l) => l.items.some((x) => x.title.id === id)));
  const on = watch || listed;
  return { icon: on ? 'bookmark-on' : 'bookmark', label: on ? t.kept : t.keep, on };
}

/** The lists Save opens, for one title. `id`: the overlay is `<id>-lists`, its lines `<id>-list-<n>` (n: the list's place) and
 *  `<id>-list-new`. */
export function ListPicker({ id, title, onClose }: { id: string; title: Title; onClose(): void }): ReactElement {
  const t = useStrings(strings);
  // Every list, re-rendering when one changes (the Watchlist with the user data).
  useLists((s) => s.lists);
  useUser((s) => s.entries[title.id]?.fav);
  // The order it opened with (a tick would bring its list first, under the finger); one made here goes last.
  const [order] = useState(() => new Map(lists.all().map((l, i) => [l.id, i])));
  const at = (l: ListInfo): number => order.get(l.id) ?? order.size;
  const all = lists.all().sort((a, b) => at(a) - at(b));
  const [making, setMaking] = useState(false);
  return (
    <>
      <MenuOverlay
        title={t.addTo}
        subtitle={title.name}
        focusKey={`${id}-lists`}
        onClose={onClose}
        testID={`${id}-lists`}
      >
        {all.map((l, n) => {
          const on = lists.has(l.id, title.id);
          // The fixed lists' names are the app's words.
          const name = l.id === WATCHLIST ? t.watchlist : l.id === FAVOURITES ? t.favourites : l.name;
          return (
            <Line
              key={l.id}
              icon={l.id === WATCHLIST ? 'bookmark' : l.id === FAVOURITES ? 'star' : 'list'}
              label={name}
              selected={on}
              focusKey={`${id}-list-${n}`}
              testID={`${id}-list-${n}`}
              onPress={() => lists.toggle(l.id, title)}
            />
          );
        })}
        <Line
          icon="plus"
          label={t.newList}
          focusKey={`${id}-list-new`}
          testID={`${id}-list-new`}
          onPress={() => setMaking(true)}
        />
      </MenuOverlay>
      {making ? (
        <ListNameDialog
          title={t.newList}
          onSave={(name) => {
            const made = lists.create(name);
            if (made) lists.toggle(made, title);
          }}
          onClose={() => setMaking(false)}
        />
      ) : null}
    </>
  );
}

/** Names a new list (Create), or renames one (`name`; Save). */
export function ListNameDialog({
  title,
  name = '',
  onSave,
  onClose,
}: {
  title: string;
  name?: string;
  onSave(name: string): void;
  onClose(): void;
}): ReactElement {
  const t = useStrings(strings);
  return (
    <NameDialog
      id="list-name"
      title={title}
      label={t.name}
      name={name}
      saveLabel={name ? t.save : t.create}
      onSave={onSave}
      onClose={onClose}
    />
  );
}

/** A list's own menu (held, Menu): Rename, Delete (asked first). Never for the fixed lists. */
export function ListMenu({
  list,
  onClose,
  onDeleted,
}: {
  list: ListInfo;
  onClose(): void;
  /** Before it goes, so the screen can move the focus from its cover. */
  onDeleted?(): void;
}): ReactElement {
  const t = useStrings(strings);
  // Rename and Delete open over the menu, which stays: when they close, so does the menu, and the focus goes back to
  // where it was before the menu (an overlay that replaced it would have no way back).
  const [step, setStep] = useState<'rename' | 'delete' | undefined>();
  return (
    <>
      <MenuOverlay title={list.name} focusKey="list-menu" onClose={onClose} testID="list-menu">
        <Line
          icon="edit"
          label={t.rename}
          focusKey="list-rename"
          testID="list-rename"
          onPress={() => setStep('rename')}
        />
        <Line
          icon="close"
          label={t.delete}
          focusKey="list-delete"
          testID="list-delete"
          onPress={() => setStep('delete')}
        />
      </MenuOverlay>
      {step === 'rename' ? (
        <ListNameDialog
          title={t.renameTitle}
          name={list.name}
          onSave={(name) => lists.rename(list.id, name)}
          onClose={onClose}
        />
      ) : step === 'delete' ? (
        <Confirm
          id="list-delete"
          title={t.deleteTitle.replace('{name}', list.name)}
          body={t.deleteBody}
          confirm={t.delete}
          onConfirm={() => {
            onDeleted?.();
            lists.remove(list.id);
          }}
          onClose={onClose}
        />
      ) : null}
    </>
  );
}
