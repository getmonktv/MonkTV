// The user's lists on screen (state/lists.ts): "Add to list" (as ARVIO's ListPickerMenu: every list, ticked where the
// title is; a choice adds or takes it off and the picker stays open; New list at the end), the name dialog that makes or
// renames one, and a list's own menu (Rename, Delete) for the Library. Centred dialogs; sheets on phones.
import { useState, type ReactElement } from 'react';
import { View } from 'react-native';
import type { Title } from '@monktv/catalog';
import { useStrings } from '../i18n';
import { FAVOURITES, lists, useLists, useUser, WATCHLIST, type ListInfo } from '../state';
import { Button, Dialog, Line, Sheet, Text, TextField, toast, useUi, type IconName } from '../ui';

const strings = {
  en: {
    addTo: 'Add to list',
    watchlist: 'Watchlist',
    favourites: 'Favourites',
    newList: 'New list',
    added: 'Added to {name}',
    removed: 'Removed from {name}',
    name: 'Name',
    save: 'Save',
    create: 'Create',
    cancel: 'Cancel',
    rename: 'Rename',
    renameTitle: 'Rename the list',
    delete: 'Delete',
    deleteTitle: 'Delete “{name}”?',
    deleteBody: 'Only the list goes: its titles stay in your other lists.',
  },
  it: {
    addTo: 'Aggiungi a una lista',
    watchlist: 'Da guardare',
    favourites: 'Preferiti',
    newList: 'Nuova lista',
    added: 'Aggiunto a {name}',
    removed: 'Tolto da {name}',
    name: 'Nome',
    save: 'Salva',
    create: 'Crea',
    cancel: 'Annulla',
    rename: 'Rinomina',
    renameTitle: 'Rinomina la lista',
    delete: 'Elimina',
    deleteTitle: 'Eliminare “{name}”?',
    deleteBody: 'Sparisce solo la lista: i suoi titoli restano nelle altre liste.',
  },
};

/** A list's name as the user reads it (the fixed ones in the app's language). */
export function useListName(): (l: ListInfo) => string {
  const t = useStrings(strings);
  return (l) => (l.id === WATCHLIST ? t.watchlist : l.id === FAVOURITES ? t.favourites : l.name);
}

export function listIcon(id: string): IconName {
  return id === WATCHLIST ? 'bookmark' : id === FAVOURITES ? 'star' : 'list';
}

/** Every list, re-rendering when one changes (the Watchlist with the user data). */
export function useAllLists(): ListInfo[] {
  useLists((s) => s.lists);
  return lists.all();
}

/** "Add to list" for one title. `id`: the overlay is `<id>-lists`, its lines `<id>-list-<n>` (n: the list's place) and
 *  `<id>-list-new`. */
export function ListPicker({ id, title, onClose }: { id: string; title: Title; onClose(): void }): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const nameOf = useListName();
  const all = useAllLists();
  useUser((s) => s.entries[title.id]?.fav);
  const [making, setMaking] = useState(false);
  const Overlay = u.stacked ? Sheet : Dialog;
  return (
    <>
      <Overlay title={t.addTo} focusKey={`${id}-lists`} onClose={onClose} testID={`${id}-lists`}>
        <Text
          variant="body"
          tone="ash"
          numberOfLines={1}
          style={{ marginTop: u.stacked ? -8 : u.px(-16), marginBottom: u.stacked ? 12 : u.px(24) }}
        >
          {title.name}
        </Text>
        {all.map((l, n) => {
          const on = lists.has(l.id, title.id);
          const name = nameOf(l);
          return (
            <Line
              key={l.id}
              icon={listIcon(l.id)}
              label={name}
              selected={on}
              focusKey={`${id}-list-${n}`}
              testID={`${id}-list-${n}`}
              onPress={() => toast((lists.toggle(l.id, title) ? t.added : t.removed).replace('{name}', name))}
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
      </Overlay>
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

/** Names a new list, or renames one (`name`). */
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
  const [value, setValue] = useState(name);
  const save = (): void => {
    if (!value.trim()) return;
    onSave(value);
    onClose();
  };
  return (
    <Dialog title={title} focusKey="list-name-dialog" onClose={onClose} testID="list-name-dialog">
      <TextField
        label={t.name}
        value={value}
        onChangeText={setValue}
        autoFocus
        returnKeyType="done"
        focusKey="list-name-input"
        testID="list-name-input"
        onSubmit={save}
      />
      <Button
        primary
        label={name ? t.save : t.create}
        focusKey="list-name-save"
        testID="list-name-save"
        onPress={save}
      />
    </Dialog>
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
  const u = useUi();
  const t = useStrings(strings);
  // Rename and Delete open over the menu, which stays: when they close, so does the menu, and the focus goes back to
  // where it was before the menu (an overlay that replaced it would have no way back).
  const [step, setStep] = useState<'rename' | 'delete' | undefined>();
  const Overlay = u.stacked ? Sheet : Dialog;
  const gap = u.stacked ? 10 : u.px(18);
  return (
    <>
      <Overlay title={list.name} focusKey="list-menu" onClose={onClose} testID="list-menu">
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
      </Overlay>
      {step === 'rename' ? (
        <ListNameDialog
          title={t.renameTitle}
          name={list.name}
          onSave={(name) => lists.rename(list.id, name)}
          onClose={onClose}
        />
      ) : step === 'delete' ? (
        <Dialog
          title={t.deleteTitle.replace('{name}', list.name)}
          focusKey="list-delete-dialog"
          initialFocus="list-delete-cancel"
          onClose={onClose}
          testID="list-delete-dialog"
        >
          <Text variant="body" tone="ash">
            {t.deleteBody}
          </Text>
          <View style={{ flexDirection: 'row', marginTop: gap }}>
            <View style={{ marginRight: gap }}>
              <Button
                danger
                label={t.delete}
                focusKey="list-delete-confirm"
                testID="list-delete-confirm"
                onPress={() => {
                  onClose();
                  onDeleted?.();
                  lists.remove(list.id);
                }}
              />
            </View>
            <Button label={t.cancel} focusKey="list-delete-cancel" testID="list-delete-cancel" onPress={onClose} />
          </View>
        </Dialog>
      ) : null}
    </>
  );
}
