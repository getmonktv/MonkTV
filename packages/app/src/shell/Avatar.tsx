// A profile's picture, as ARVIO's: its own photo, else one of the app's brush avatars (ui/avatars), else the name's
// initial on its colour. The profile dialog (a new profile; Settings › a profile › Avatar) as ARVIO's: the preview with
// Upload, Change and Remove photo, the name, the avatars in a row per category (a "none" first) and Create / Cancel.
// Wide screens put the preview, name and buttons on the left and the rows on the right; phones stack them, with
// Create and Cancel kept above the keyboard.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import { useStrings } from '../i18n';
import { Picture, lru, platform } from '../platform';
import { AVATAR_COLORS, AVATAR_GROUPS, photoKey, type AvatarId, type Profile } from '../state';
import { AVATAR_INK, AVATAR_INK_SOFT, NO_AVATAR, avatarArt } from '../ui/avatars';
import {
  AvatarArt,
  font,
  Button,
  Dialog,
  FocusGroup,
  Focusable,
  Text,
  TextField,
  color,
  focusScrolls,
  glides,
  offsetToShow,
  toast,
  useUi,
} from '../ui';
import { shellStrings } from './strings';

/** A photo is kept at this side (px): the largest avatar on screen ("Who's watching?" on a phone, 104 pt at 3×, is
 *  312 px; a TV's 200 px). */
const PHOTO_SIDE = 256;

const FILL = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 };

/** The photos of the profiles shown, read from kv once each (a few dozen KB apiece; a device has 6 profiles at most). */
const photos = lru<string, string>(6);

/** A profile's stored photo, once read (`version` is `Profile.photo`). */
function usePhoto(id: string | undefined, version: number | undefined): string | undefined {
  const key = id && version ? `${id}:${version}` : undefined;
  const [, loaded] = useState(0);
  const got = key ? photos.get(key) : undefined;
  useEffect(() => {
    if (!key || !id || photos.get(key)) return;
    let live = true;
    platform.kv.get<string>(photoKey(id)).then(
      (v) => {
        if (typeof v !== 'string') return;
        photos.set(key, v);
        if (live) loaded((n) => n + 1);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [key, id]);
  return got;
}

/** A picture's rounded square of side `size`, its content centred. */
const tileOf = (size: number) =>
  ({
    width: size,
    height: size,
    borderRadius: Math.round(size * 0.18),
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  }) as const;

type Who = Pick<Profile, 'name' | 'color' | 'avatar'> & Partial<Pick<Profile, 'id' | 'photo'>>;

/** The profile's photo, avatar or initial in a rounded square of side `size` (a circle: `round`, the menu's). `photo`:
 *  a photo not stored yet (a dialog's preview); null: none, whatever is stored. */
export function Avatar({
  profile,
  size,
  photo,
  round,
}: {
  profile: Who;
  size: number;
  photo?: string | null;
  round?: boolean;
}): ReactElement {
  const t = useStrings(shellStrings).profiles;
  const stored = usePhoto(photo === undefined ? profile.id : undefined, profile.photo);
  const shown = photo ?? (photo === null ? undefined : stored);
  const box = { ...tileOf(size), ...(round ? { borderRadius: size / 2 } : {}) };
  if (shown)
    return (
      <View style={box}>
        <Picture uri={shown} width={size} height={size} fit="cover" fade={false} />
      </View>
    );
  const id = profile.avatar;
  if (avatarArt(id)) {
    return (
      <View style={box}>
        <AvatarArt id={id!} size={size} />
        {/* A line edge, as a card's: a dark ground stays apart from a Night surface, a light one from Paper. */}
        <View style={[FILL, { borderRadius: box.borderRadius, borderWidth: 1, borderColor: color.hairline }]} />
      </View>
    );
  }
  const initial = Array.from(profile.name.trim() || t.main)[0]!.toUpperCase();
  return (
    <View style={[box, { backgroundColor: AVATAR_COLORS[profile.color % AVATAR_COLORS.length] }]}>
      <Text style={{ color: AVATAR_INK, fontSize: Math.round(size * 0.5), lineHeight: size, ...font('700') }}>
        {initial}
      </Text>
    </View>
  );
}

/** The picker's value: an avatar, or '' for none (the initial). */
type Choice = AvatarId | '';
const avatarKey = (id: Choice): string => (id ? `avatar-${id}` : 'avatar-none');

/** One category's avatars in a row that scrolls sideways (the first row starts with "none": the initial). */
function AvatarRow({
  ids,
  none,
  value,
  onPick,
}: {
  ids: readonly AvatarId[];
  none: boolean;
  value: Choice;
  onPick(id: Choice): void;
}): ReactElement {
  const u = useUi();
  const t = useStrings(shellStrings).profiles;
  const cell = u.stacked ? 48 : u.px(104);
  const gap = u.stacked ? 8 : u.px(16);
  const pad = u.stacked ? 2 : u.ring + u.ringGap + u.lift + u.px(4);
  const step = cell + gap;
  const tile = tileOf(cell);
  const items: readonly Choice[] = none ? ['', ...ids] : ids;
  const scroll = useRef<ScrollViewInstance>(null);
  const view = useRef({ x: 0, w: 0 });
  const reveal = (i: number): void => {
    if (!focusScrolls()) return;
    const v = view.current;
    const to = offsetToShow(v.x, v.w, pad + i * step, cell, gap + pad);
    if (Math.abs(to - v.x) < 1) return;
    v.x = to;
    scroll.current?.scrollTo({ x: to, animated: glides() });
  };
  return (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      scrollEventThrottle={64}
      onLayout={(e) => {
        view.current.w = e.nativeEvent.layout.width;
      }}
      onScroll={(e) => {
        view.current.x = e.nativeEvent.contentOffset.x;
      }}
      contentContainerStyle={{ padding: pad }}
    >
      {items.map((id, i) => {
        const on = id === value;
        return (
          <Focusable
            key={id || 'none'}
            focusKey={avatarKey(id)}
            testID={`profile-avatar-${id || 'none'}`}
            label={id ? t.avatars[id] : t.noAvatar}
            checked={on}
            ringRadius={tile.borderRadius + u.ringGap}
            onFocus={() => reveal(i)}
            onPress={() => onPick(id)}
            style={{ width: cell, height: cell, marginRight: i < items.length - 1 ? gap : 0 }}
          >
            {id ? (
              <Avatar profile={{ name: '', color: 0, avatar: id }} size={cell} photo={null} />
            ) : (
              <View style={[tile, { backgroundColor: NO_AVATAR }]}>
                {on ? null : (
                  <Text style={{ color: AVATAR_INK_SOFT, fontSize: Math.round(cell * 0.36), ...font('600') }}>Aa</Text>
                )}
              </View>
            )}
            {/* The chosen avatar: a 1.5 px edge in the text colour (docs/design.md › Components). */}
            {on ? (
              <View
                style={[FILL, { borderRadius: tile.borderRadius, borderWidth: 1.5, borderColor: color.bone }]}
                testID="avatar-chosen"
              />
            ) : null}
          </Focusable>
        );
      })}
    </ScrollView>
  );
}

/** "Choose an avatar": a labelled row per category, as ARVIO's. */
function AvatarRows({ value, onPick }: { value: Choice; onPick(id: Choice): void }): ReactElement {
  const u = useUi();
  const t = useStrings(shellStrings).profiles;
  return (
    <FocusGroup focusKey="profile-avatars" preferred={avatarKey(value)} testID="profile-avatars">
      {u.stacked ? (
        <Text variant="body" style={{ ...font('600'), marginBottom: 4 }}>
          {t.chooseAvatar}
        </Text>
      ) : null}
      {(Object.keys(AVATAR_GROUPS) as (keyof typeof AVATAR_GROUPS)[]).map((c, i) => (
        <View key={c} style={{ marginTop: i && u.stacked ? 4 : 0 }}>
          <Text variant="caption" tone="ash" style={{ marginLeft: u.stacked ? 2 : u.px(8) }}>
            {t.categories[c]}
          </Text>
          <AvatarRow ids={AVATAR_GROUPS[c]} none={i === 0} value={value} onPick={onPick} />
        </View>
      ))}
    </FocusGroup>
  );
}

/** What the dialog gives back: the name (when it asks for one), the avatar ('': none) and the photo (a new one, null
 *  when removed, undefined when kept). */
interface ProfileChoice {
  name: string;
  avatar: AvatarId | undefined;
  photo: string | null | undefined;
}

/** A new profile (with its name) or a profile's avatar, as ARVIO's profile dialog. */
export function ProfileDialog({
  title,
  confirm,
  profile,
  askName,
  onDone,
  onClose,
  testID,
}: {
  title: string;
  confirm: string;
  profile: Who;
  askName: boolean;
  onDone(c: ProfileChoice): void;
  onClose(): void;
  testID: string;
}): ReactElement {
  const u = useUi();
  const t = useStrings(shellStrings).profiles;
  const [name, setName] = useState(profile.name);
  const [avatar, setAvatar] = useState<Choice>(profile.avatar ?? '');
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | undefined>();
  const hasPhoto = photo ? true : photo === null ? false : !!profile.photo;
  const gap = u.stacked ? 12 : u.px(20);
  const done = (): void => {
    const n = name.trim().slice(0, 40);
    if (askName && !n) {
      setError(t.nameNeeded);
      return;
    }
    onDone({ name: n, avatar: avatar || undefined, photo });
  };
  const pick = async (): Promise<void> => {
    if (!platform.pickPhoto) {
      toast(t.noPicker);
      return;
    }
    try {
      const got = await platform.pickPhoto(PHOTO_SIDE);
      if (!got) return;
      // As ARVIO: a photo takes the avatar's place, and an avatar the photo's.
      setPhoto(got);
      setAvatar('');
    } catch {
      toast(t.photoFailed, 'error');
    }
  };
  const preview = (
    <Avatar
      profile={{ ...profile, name: name || t.main, ...(avatar ? { avatar } : { avatar: undefined }) }}
      size={u.stacked ? 80 : u.px(200)}
      {...(photo !== undefined ? { photo } : {})}
    />
  );
  const photoButtons = (
    <View>
      <Button
        icon="upload"
        label={hasPhoto ? t.changePhoto : t.uploadPhoto}
        focusKey="profile-photo"
        testID="profile-photo"
        onPress={() => void pick()}
      />
      {hasPhoto ? (
        <View style={{ marginTop: gap / 2 }}>
          <Button
            label={t.removePhoto}
            focusKey="profile-photo-remove"
            testID="profile-photo-remove"
            onPress={() => setPhoto(null)}
          />
        </View>
      ) : null}
    </View>
  );
  const nameField = askName ? (
    <TextField
      label={t.name}
      value={name}
      onChangeText={(v) => {
        setName(v);
        setError(undefined);
      }}
      focusKey={`${testID}-name`}
      testID={`${testID}-name`}
      then={`${testID}-ok`}
      {...(error ? { error } : {})}
    />
  ) : null;
  const buttons = (
    <View>
      <Button primary label={confirm} focusKey={`${testID}-ok`} testID={`${testID}-ok`} onPress={done} />
      <View style={{ marginTop: gap / 2 }}>
        <Button label={t.cancel} focusKey={`${testID}-cancel`} testID={`${testID}-cancel`} onPress={onClose} />
      </View>
    </View>
  );
  const rows = (
    <AvatarRows
      value={avatar}
      onPick={(id) => {
        setAvatar(id);
        if (hasPhoto) setPhoto(null);
      }}
    />
  );
  return (
    <Dialog
      title={title}
      focusKey={testID}
      initialFocus={askName ? `${testID}-name` : `${testID}-ok`}
      onClose={onClose}
      testID={testID}
      wide
      // A phone: Create stays above the keyboard while the name is typed (Return only closes the keyboard).
      {...(u.stacked ? { actions: buttons } : {})}
    >
      {u.stacked ? (
        <View>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: gap }}>
            {preview}
            <View style={{ flex: 1, marginLeft: gap }}>{photoButtons}</View>
          </View>
          {nameField}
          {rows}
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
          <View style={{ width: u.px(400), marginRight: u.px(48), alignItems: 'stretch' }}>
            <View style={{ alignItems: 'center', marginBottom: gap }}>{preview}</View>
            <View style={{ marginBottom: gap }}>{photoButtons}</View>
            {nameField}
            {buttons}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>{rows}</View>
        </View>
      )}
    </Dialog>
  );
}
