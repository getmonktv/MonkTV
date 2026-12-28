// A profile's picture: its own photo, else one of the app's brush avatars (ui/avatars), else the name's
// initial on its colour. The pictures to choose from (`AvatarRows`: a row per category, then Yours: the initial and
// the photo), shared by the first run's Avatar step and the edit dialog (Settings › a profile › Avatar: the preview,
// the rows, Save / Cancel; wide screens put the preview and buttons on the left, the rows on the right).
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { useStrings } from '../i18n';
import { Picture, lru, platform } from '../platform';
import { AVATAR_COLORS, AVATAR_GROUPS, profiles, type AvatarId, type Profile } from '../state';
import { avatarArt } from '../ui/avatars';
import {
  SideArrows,
  useSideArrows,
  AvatarArt,
  font,
  Button,
  Dialog,
  FocusGroup,
  Focusable,
  Icon,
  Text,
  color,
  focusScrolls,
  glides,
  offsetToShow,
  toast,
  useUi,
} from '../ui';
import { shellStrings } from './strings';

type ShellStrings = (typeof shellStrings)['en'];

/** A photo is kept at this side (px): the largest avatar on screen ("Who's watching?" on a phone, 104 pt at 3×, is
 *  312 px; a TV's 200 px). */
const PHOTO_SIDE = 256;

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
    profiles.photo(id).then(
      (v) => {
        if (v === undefined) return;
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
export const tileOf = (size: number) =>
  ({
    width: size,
    height: size,
    borderRadius: Math.round(size * 0.18),
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  }) as const;

/** A profile's name as shown: the main profile's default until it is named. */
export function profileName(p: Pick<Profile, 'name'>, main: string): string {
  return p.name.trim() || main;
}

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
  // A line edge, as a card's: a dark ground stays apart from a Night surface, a light one from Paper.
  const edge = (
    <View
      style={[StyleSheet.absoluteFill, { borderRadius: box.borderRadius, borderWidth: 1, borderColor: color.hairline }]}
    />
  );
  const id = profile.avatar;
  if (avatarArt(id)) {
    return (
      <View style={box}>
        <AvatarArt id={id!} size={size} />
        {edge}
      </View>
    );
  }
  const initial = Array.from(profileName(profile, t.main))[0]!.toUpperCase();
  const tint = AVATAR_COLORS[profile.color % AVATAR_COLORS.length]!;
  return (
    <View style={[box, { backgroundColor: tint.ground }]}>
      <Text style={{ color: tint.letter, fontSize: Math.round(size * 0.5), lineHeight: size, ...font('700') }}>
        {initial}
      </Text>
      {edge}
    </View>
  );
}

/** A choice of picture: one of the avatars, '' for the initial on its colour, or 'photo' (the profile's own). */
export type AvatarChoice = AvatarId | '' | 'photo';
/** The focus key of a choice's tile. */
export const avatarKey = (c: AvatarChoice): string =>
  c === 'photo' ? 'avatar-photo' : c ? `avatar-${c}` : 'avatar-initial';

/** A profile's picture as it is now. */
export const choiceOf = (p: Who): AvatarChoice => (p.photo ? 'photo' : (p.avatar ?? ''));

/** Gives profile `p` the picture chosen (a photo just picked with 'photo'): a photo takes the avatar's place on screen
 *  and leaves the avatar as it was; any other choice removes the photo. */
export function chooseAvatar(p: Profile, c: AvatarChoice, photo?: string): void {
  if (c === 'photo') {
    if (photo) void profiles.setPhoto(p.id, photo);
    return;
  }
  profiles.edit(p.id, { avatar: c || undefined });
  if (p.photo) void profiles.setPhoto(p.id, undefined);
}

/** Asks the device for a photo, its centre square at the stored size: the data URL; undefined when the user cancels or
 *  the device has no picker (a toast says so); 'failed' when no photo could be opened (a toast says so). */
export async function askPhoto(t: ShellStrings['profiles']): Promise<string | 'failed' | undefined> {
  if (!platform.pickPhoto) {
    toast(t.noPicker);
    return undefined;
  }
  try {
    return (await platform.pickPhoto(PHOTO_SIDE)) || undefined;
  } catch {
    toast(t.photoFailed, 'error');
    return 'failed';
  }
}

/** The widest row: six tiles. */
const MOST = Math.max(...Object.values(AVATAR_GROUPS).map((g) => g.length));
/** A row's tile, the space between tiles, the room kept round them (a TV's ring and lift) and six tiles' width. On
 *  phones six tiles take the `room` the rows have, 48 pt down to 40 (the edit dialog's card is narrower than a page);
 *  below that they scroll sideways. */
const rowSizes = (u: ReturnType<typeof useUi>, room?: number) => {
  const gap = u.size(8, 16);
  const pad = u.stacked ? 2 : u.focusRoom + u.px(4);
  const fit = room ? Math.floor((room - 2 * pad - (MOST - 1) * gap) / MOST) : 48;
  const cell = u.stacked ? Math.max(40, Math.min(48, fit)) : u.px(104);
  return { cell, gap, pad, width: MOST * cell + (MOST - 1) * gap };
};

/** One labelled row of tiles that scrolls sideways where it does not fit. */
function AvatarRow({
  label,
  items,
  value,
  room,
  onPick,
  tile: draw,
}: {
  label: string;
  items: readonly AvatarChoice[];
  value: AvatarChoice;
  room: number | undefined;
  onPick(c: AvatarChoice): void;
  tile(c: AvatarChoice, cell: number): { label: string; art: ReactElement };
}): ReactElement {
  const u = useUi();
  const { cell, gap, pad } = rowSizes(u, room);
  const step = cell + gap;
  const tile = tileOf(cell);
  const scroll = useRef<ScrollViewInstance>(null);
  const side = useSideArrows(scroll);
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
    <View>
      <Text variant="caption" tone="ash" style={{ marginLeft: pad }}>
        {label}
      </Text>
      <View>
        <ScrollView
          ref={scroll}
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={64}
          onLayout={(e) => {
            view.current.w = e.nativeEvent.layout.width;
            side.onLayout(e);
          }}
          onScroll={(e) => {
            view.current.x = e.nativeEvent.contentOffset.x;
            side.onScroll(e);
          }}
          onContentSizeChange={side.onContentSizeChange}
          contentContainerStyle={{ padding: pad }}
        >
          {items.map((c, i) => {
            const on = c === value;
            const d = draw(c, cell);
            return (
              <Focusable
                key={avatarKey(c)}
                focusKey={avatarKey(c)}
                testID={`profile-${avatarKey(c)}`}
                label={d.label}
                checked={on}
                ringRadius={tile.borderRadius + u.ringGap}
                onFocus={() => reveal(i)}
                onPress={() => onPick(c)}
                style={{ width: cell, height: cell, marginRight: i < items.length - 1 ? gap : 0 }}
              >
                {d.art}
                {/* The chosen picture: a 1.5 px edge in the text colour (docs/design.md › Components). */}
                {on ? (
                  <View
                    style={[
                      StyleSheet.absoluteFill,
                      { borderRadius: tile.borderRadius, borderWidth: 1.5, borderColor: color.bone },
                    ]}
                    testID="avatar-chosen"
                  />
                ) : null}
              </Focusable>
            );
          })}
        </ScrollView>
        <SideArrows state={side} inset={pad} />
      </View>
    </View>
  );
}

/** The pictures to choose from: a labelled row per category of avatars, then Yours: the initial on the
 *  profile's colour and its photo (Photo picks one, again each time; where the device has no picker it says so). The
 *  first run's Avatar step and the edit dialog both use it. `photo`: a photo picked and not stored yet. */
export function AvatarRows({
  profile,
  value,
  photo,
  onPick,
  onPhoto,
}: {
  profile: Who;
  value: AvatarChoice;
  photo?: string | undefined;
  onPick(c: Exclude<AvatarChoice, 'photo'>): void;
  onPhoto(): void;
}): ReactElement {
  const u = useUi();
  const t = useStrings(shellStrings).profiles;
  const draw = (c: AvatarChoice, cell: number): { label: string; art: ReactElement } => {
    if (c === 'photo') {
      const can = !!platform.pickPhoto;
      return {
        label: t.photo,
        art:
          value === 'photo' ? (
            <Avatar profile={profile} size={cell} {...(photo ? { photo } : {})} />
          ) : (
            <View style={[tileOf(cell), { backgroundColor: color.card, borderWidth: 1, borderColor: color.line2 }]}>
              <Icon name="upload" size={Math.round(cell * 0.36)} color={can ? color.bone : color.ash} />
            </View>
          ),
      };
    }
    if (!c)
      return {
        label: t.initial,
        art: <Avatar profile={{ name: profile.name, color: profile.color }} size={cell} photo={null} />,
      };
    return {
      label: t.avatars[c],
      art: <Avatar profile={{ name: '', color: 0, avatar: c }} size={cell} photo={null} />,
    };
  };
  const pick = (c: AvatarChoice): void => (c === 'photo' ? onPhoto() : onPick(c));
  // On phones the rows are as wide as the widest at 48 pt, at most the room there is, and centred, under a centred
  // picture and title; the tiles then fit six in the width they got (48 until it is known).
  const [room, setRoom] = useState<number>();
  const { pad, width } = rowSizes(u);
  return (
    <FocusGroup
      focusKey="profile-avatars"
      preferred={avatarKey(value)}
      testID="profile-avatars"
      // Wide: the room round the tiles hangs outside, so captions and tiles start on the column's edge.
      style={u.stacked ? { width: width + 2 * pad, maxWidth: '100%', alignSelf: 'center' } : { marginHorizontal: -pad }}
    >
      <View
        onLayout={
          u.stacked
            ? (e) => {
                const w = Math.floor(e.nativeEvent.layout.width);
                if (w !== room) setRoom(w);
              }
            : undefined
        }
      >
        {(Object.keys(AVATAR_GROUPS) as (keyof typeof AVATAR_GROUPS)[]).map((c, i) => (
          <View key={c} style={{ marginTop: i && u.stacked ? 4 : 0 }}>
            <AvatarRow
              label={t.categories[c]}
              items={AVATAR_GROUPS[c]}
              value={value}
              room={room}
              onPick={pick}
              tile={draw}
            />
          </View>
        ))}
        <View style={{ marginTop: u.stacked ? 4 : 0 }}>
          <AvatarRow label={t.yours} items={YOURS} value={value} room={room} onPick={pick} tile={draw} />
        </View>
      </View>
    </FocusGroup>
  );
}
const YOURS: readonly AvatarChoice[] = ['', 'photo'];

/** What the dialog gives back: the picture chosen, and a photo just picked with 'photo'. */
interface ProfileChoice {
  choice: AvatarChoice;
  photo?: string;
}

const ID = 'profile-avatar-dialog';

/** A profile's picture (Settings › a profile › Avatar): the preview and the same rows as
 *  the first run's Avatar step; Save / Cancel. */
export function ProfileDialog({
  profile,
  onDone,
  onClose,
}: {
  profile: Who;
  onDone(c: ProfileChoice): void;
  onClose(): void;
}): ReactElement {
  const u = useUi();
  const s = useStrings(shellStrings);
  const t = s.profiles;
  const [choice, setChoice] = useState<AvatarChoice>(choiceOf(profile));
  const [photo, setPhoto] = useState<string | undefined>();
  const gap = u.size(12, 20);
  const done = (): void => onDone({ choice, ...(choice === 'photo' && photo ? { photo } : {}) });
  const shown: Who = {
    ...profile,
    avatar: choice && choice !== 'photo' ? choice : choice === 'photo' ? profile.avatar : undefined,
    photo: choice === 'photo' ? profile.photo : undefined,
  };
  const preview = (
    <Avatar
      profile={shown}
      size={u.size(80, 200)}
      {...(choice === 'photo' && photo ? { photo } : choice !== 'photo' ? { photo: null } : {})}
    />
  );
  const buttons = (
    <View>
      <Button primary label={s.save} focusKey={`${ID}-ok`} testID={`${ID}-ok`} onPress={done} />
      <View style={{ marginTop: gap / 2 }}>
        <Button label={t.cancel} focusKey={`${ID}-cancel`} testID={`${ID}-cancel`} onPress={onClose} />
      </View>
    </View>
  );
  const rows = (
    <AvatarRows
      profile={shown}
      value={choice}
      photo={photo}
      onPick={setChoice}
      onPhoto={() =>
        void askPhoto(t).then((got) => {
          if (!got || got === 'failed') return;
          setPhoto(got);
          setChoice('photo');
        })
      }
    />
  );
  return (
    <Dialog
      title={t.avatar}
      focusKey={ID}
      initialFocus={`${ID}-ok`}
      onClose={onClose}
      testID={ID}
      wide
      // A phone: Save stays under the rows, above the home indicator.
      {...(u.stacked ? { actions: buttons } : {})}
    >
      {u.stacked ? (
        <View>
          <View style={{ alignItems: 'center', marginBottom: gap }}>{preview}</View>
          {rows}
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
          <View style={{ flex: 1, marginRight: u.px(48) }}>
            <View style={{ alignItems: 'center', marginBottom: gap }}>{preview}</View>
            {buttons}
          </View>
          <View style={{ width: rowSizes(u).width }}>{rows}</View>
        </View>
      )}
    </Dialog>
  );
}
