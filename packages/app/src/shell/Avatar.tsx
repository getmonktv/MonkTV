// A profile's picture, as ARVIO's: its own photo, else one of the 84 avatars on its gradient, else the name's initial
// on its colour. The profile dialog (a new profile; Settings › a profile › Avatar) as ARVIO's: the preview with Upload,
// Change and Remove photo, the name, the avatars in a row per category (a "none" first) and Create / Cancel. Wide
// screens put the preview, name and buttons on the left and the rows on the right; phones stack them. A row draws only
// the avatars in and next to its view, so only those are decoded.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import { useStrings } from '../i18n';
import { Gradient, Picture, lru, platform } from '../platform';
import { AVATAR_COLORS, photoKey, type Profile } from '../state';
import { AVATAR_CATEGORIES, AVATAR_IMAGES, avatarGradient } from '../ui/avatars';
import {
  Button,
  Dialog,
  FocusGroup,
  Focusable,
  Icon,
  Text,
  TextField,
  color,
  focusScrolls,
  glides,
  offsetToShow,
  scrim,
  toast,
  useUi,
} from '../ui';
import { shellStrings } from './strings';

/** A photo is kept at this side (px): the largest avatar on screen ("Who's watching?" on a phone, 104 pt at 3×, is
 *  312 px; a TV's 200 px). */
export const PHOTO_SIDE = 256;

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

type Who = Pick<Profile, 'name' | 'color' | 'avatar'> & Partial<Pick<Profile, 'id' | 'photo'>>;

/** The profile's photo, avatar or initial in a rounded square of side `size`. `photo`: a photo not stored yet (a
 *  dialog's preview); null: none, whatever is stored. */
export function Avatar({ profile, size, photo }: { profile: Who; size: number; photo?: string | null }): ReactElement {
  const t = useStrings(shellStrings).profiles;
  const stored = usePhoto(photo === undefined ? profile.id : undefined, profile.photo);
  const shown = photo ?? (photo === null ? undefined : stored);
  const box = {
    width: size,
    height: size,
    borderRadius: Math.round(size * 0.18),
    overflow: 'hidden' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
  if (shown)
    return (
      <View style={box}>
        <Picture uri={shown} width={size} height={size} fit="cover" fade={false} />
      </View>
    );
  const id = profile.avatar;
  const image = id ? AVATAR_IMAGES[id - 1] : undefined;
  if (id && image !== undefined) {
    const pad = Math.round(size * 0.09);
    return (
      <View style={box}>
        <Gradient colors={avatarGradient(id)} direction="down" style={FILL} />
        <Picture uri={image} width={size - 2 * pad} height={size - 2 * pad} fit="contain" fade={false} />
      </View>
    );
  }
  const initial = Array.from(profile.name.trim() || t.main)[0]!.toUpperCase();
  return (
    <View style={[box, { backgroundColor: AVATAR_COLORS[profile.color % AVATAR_COLORS.length] }]}>
      <Text style={{ color: '#FFFFFF', fontSize: Math.round(size * 0.5), lineHeight: size, fontWeight: '700' }}>
        {initial}
      </Text>
    </View>
  );
}

const avatarKey = (id: number): string => (id ? `avatar-${id}` : 'avatar-none');

/** One category's avatars in a row that scrolls sideways (the first row starts with "none": the initial). */
function AvatarRow({
  ids,
  none,
  value,
  onPick,
}: {
  ids: readonly number[];
  none: boolean;
  value: number;
  onPick(id: number): void;
}): ReactElement {
  const u = useUi();
  const t = useStrings(shellStrings).profiles;
  const cell = u.stacked ? 48 : u.px(104);
  const gap = u.stacked ? 8 : u.px(16);
  const pad = u.stacked ? 2 : u.ring + u.ringGap + u.lift + u.px(4);
  const step = cell + gap;
  const items = none ? [0, ...ids] : ids;
  const scroll = useRef<ScrollViewInstance>(null);
  const view = useRef({ x: 0, w: 0 });
  // The avatars drawn: those in view and a view's width either side; the others are their gradient.
  const [range, setRange] = useState<[number, number]>([0, -1]);
  const measure = (): void => {
    const { x, w } = view.current;
    const from = Math.max(0, Math.floor((x - pad - w) / step));
    const to = Math.ceil((x - pad + 2 * w) / step);
    if (from !== range[0] || to !== range[1]) setRange([from, to]);
  };
  const reveal = (i: number): void => {
    if (!focusScrolls()) return;
    const v = view.current;
    const to = offsetToShow(v.x, v.w, pad + i * step, cell, gap + pad);
    if (Math.abs(to - v.x) < 1) return;
    v.x = to;
    scroll.current?.scrollTo({ x: to, animated: glides() });
    measure();
  };
  return (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      scrollEventThrottle={64}
      onLayout={(e) => {
        view.current.w = e.nativeEvent.layout.width;
        measure();
      }}
      onScroll={(e) => {
        view.current.x = e.nativeEvent.contentOffset.x;
        measure();
      }}
      contentContainerStyle={{ padding: pad }}
    >
      {items.map((id, i) => {
        const on = id === value;
        return (
          <Focusable
            key={id}
            focusKey={avatarKey(id)}
            testID={`profile-avatar-${id}`}
            label={id ? `${t.avatar} ${id}` : t.noAvatar}
            checked={on}
            ringRadius={Math.round(cell * 0.18) + u.ringGap}
            onFocus={() => reveal(i)}
            onPress={() => onPick(id)}
            style={{ width: cell, height: cell, marginRight: i < items.length - 1 ? gap : 0 }}
          >
            {id ? (
              i >= range[0] && i <= range[1] ? (
                <Avatar profile={{ name: '', color: 0, avatar: id }} size={cell} photo={null} />
              ) : (
                <View style={{ width: cell, height: cell, borderRadius: Math.round(cell * 0.18), overflow: 'hidden' }}>
                  <Gradient colors={avatarGradient(id)} direction="down" style={FILL} />
                </View>
              )
            ) : (
              <View
                style={{
                  width: cell,
                  height: cell,
                  borderRadius: Math.round(cell * 0.18),
                  overflow: 'hidden',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Gradient colors={['#2A2A2A', '#333333']} direction="down" style={FILL} />
                {on ? null : (
                  <Text
                    style={{ color: 'rgba(255,255,255,0.7)', fontSize: Math.round(cell * 0.36), fontWeight: '600' }}
                  >
                    Aa
                  </Text>
                )}
              </View>
            )}
            {on ? (
              <View
                style={[
                  FILL,
                  {
                    borderRadius: Math.round(cell * 0.18),
                    borderWidth: 2,
                    borderColor: color.bone,
                    backgroundColor: scrim(0.35),
                    alignItems: 'center',
                    justifyContent: 'center',
                  },
                ]}
              >
                <Icon name="check" size={Math.round(cell * 0.42)} color="#FFFFFF" />
              </View>
            ) : null}
          </Focusable>
        );
      })}
    </ScrollView>
  );
}

/** "Choose an avatar": a labelled row per category, as ARVIO's. */
function AvatarRows({ value, onPick }: { value: number; onPick(id: number): void }): ReactElement {
  const u = useUi();
  const t = useStrings(shellStrings).profiles;
  return (
    <FocusGroup focusKey="profile-avatars" preferred={avatarKey(value)} testID="profile-avatars">
      {u.stacked ? (
        <Text variant="body" style={{ fontWeight: '600', marginBottom: 4 }}>
          {t.chooseAvatar}
        </Text>
      ) : null}
      {AVATAR_CATEGORIES.map((c, i) => (
        <View key={c.id} style={{ marginTop: i && u.stacked ? 4 : 0 }}>
          <Text variant="caption" tone="ash" style={{ marginLeft: u.stacked ? 2 : u.px(8) }}>
            {t.categories[c.id]}
          </Text>
          <AvatarRow ids={c.avatars} none={i === 0} value={value} onPick={onPick} />
        </View>
      ))}
    </FocusGroup>
  );
}

/** What the dialog gives back: the name (when it asks for one), the avatar (0: none) and the photo (a new one, null
 *  when removed, undefined when kept). */
export interface ProfileChoice {
  name: string;
  avatar: number;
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
  const [avatar, setAvatar] = useState(profile.avatar ?? 0);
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
    onDone({ name: n, avatar, photo });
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
      setAvatar(0);
    } catch {
      toast(t.photoFailed, 'error');
    }
  };
  const preview = (
    <Avatar
      profile={{ ...profile, name: name || t.main, avatar }}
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
      returnKeyType="done"
      focusKey={`${testID}-name`}
      testID={`${testID}-name`}
      {...(error ? { error } : {})}
      onSubmit={done}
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
    >
      {u.stacked ? (
        <View>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: gap }}>
            {preview}
            <View style={{ flex: 1, marginLeft: gap }}>{photoButtons}</View>
          </View>
          {nameField}
          {rows}
          <View style={{ marginTop: gap }}>{buttons}</View>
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
