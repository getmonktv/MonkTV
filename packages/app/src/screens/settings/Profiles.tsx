// Settings › Profiles: switch profile (the picker), the device's profiles and a new one (its first run, ending in its
// Home); a profile's page (name, avatar or photo, kids, PIN, remove). A kids profile sees only Switch profile. A profile with a PIN asks it before its page opens,
// unless it is the one in use.
import { useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { useStrings } from '../../i18n';
import { nav } from '../../nav';
import {
  MAX_PROFILES,
  profiles,
  removeProfile,
  startProfile,
  useProfile,
  useProfiles,
  type Profile,
} from '../../state';
import {
  Focusable,
  Group,
  Icon,
  Line,
  Rule,
  Text,
  color,
  lineStyles,
  toast,
  useRowFrame,
  useUi,
  Confirm,
  NameDialog,
  Section,
} from '../../ui';
import { Avatar, ProfileDialog, chooseAvatar, profileName } from '../../shell/Avatar';
import { PinDialog } from '../../shell/Profiles';
import { shellStrings } from '../../shell/strings';
import { Page } from './controls';
import type { Go } from './Sources';
import type { SettingsStrings } from './strings';

export function ProfilesBody({ t, go, keep }: { t: SettingsStrings; go: Go; keep(focus: string): void }): ReactElement {
  const p = t.profiles;
  const main = useStrings(shellStrings).profiles.main;
  const list = useProfiles((s) => s.list);
  const me = useProfile();
  // The new profile's first run, in its place (state's startProfile); Back on its Name comes back here, on Add.
  const add = (): void => {
    keep('settings-profile-add');
    const was = nav.getState();
    void startProfile(
      'settings',
      () => nav.restart(),
      () => nav.setState({ ...was, exitPrompt: false, last: 'reset' }, true),
    );
  };
  return (
    <View testID="settings-profiles">
      {list.length > 1 ? (
        <Line
          icon="profile"
          label={p.switchTo}
          chevron
          focusKey="settings-profile-switch"
          testID="settings-profile-switch"
          onPress={() => profiles.pick('closable')}
        />
      ) : null}
      {me.kids ? null : (
        <>
          <Section label={t.sections.profiles} />
          <Group>
            {list.map((x) => (
              <ProfileRow
                key={x.id}
                profile={x}
                name={profileName(x, main)}
                state={x.id === me.id ? p.inUse : x.kids ? p.kids : ''}
                onPress={() => go({ page: 'profile', id: x.id }, `settings-profile-${x.id}`)}
              />
            ))}
            {list.length < MAX_PROFILES ? (
              <Line
                icon="plus"
                label={p.add}
                focusKey="settings-profile-add"
                testID="settings-profile-add"
                onPress={add}
              />
            ) : null}
          </Group>
        </>
      )}
    </View>
  );
}

/** A profile in the list: its avatar, its name, a lock when it has a PIN, In use or Kids, and its page's chevron. */
function ProfileRow({
  profile,
  name,
  state,
  onPress,
}: {
  profile: Profile;
  name: string;
  state: string;
  onPress(): void;
}): ReactElement {
  const u = useUi();
  const st = lineStyles(u);
  const frame = useRowFrame();
  return (
    <Focusable
      focusKey={`settings-profile-${profile.id}`}
      testID={`settings-profile-${profile.id}`}
      label={name}
      ringRadius={frame.corners}
      lift={false}
      style={[st.line, frame.band]}
      focusStyle={frame.raised}
      onPress={onPress}
    >
      {(focused) => (
        <>
          {frame.rule ? <Rule inset={st.line.paddingHorizontal} hidden={focused} /> : null}
          <Avatar profile={profile} size={u.size(36, 56)} />
          <Text variant="body" numberOfLines={1} style={[st.lineText, { marginLeft: st.gap }]}>
            {name}
          </Text>
          {profile.pin ? <Icon name="lock" size={st.chevron} color={color.ash} /> : null}
          <Text variant="body" tone="ash" numberOfLines={1} style={{ marginLeft: st.gap }}>
            {state}
          </Text>
          <Icon name="chevron-right" size={st.chevron} color={color.ash} />
        </>
      )}
    </Focusable>
  );
}

/** A profile's page. One with a PIN that is not in use asks for it first (Cancel goes back). */
export function ProfilePage({ t, id }: { t: SettingsStrings; id: string }): ReactElement | null {
  const p = t.profiles;
  const shell = useStrings(shellStrings).profiles;
  const profile = useProfiles((s) => s.list.find((x) => x.id === id));
  const current = useProfiles((s) => s.current);
  const count = useProfiles((s) => s.list.length);
  const [open, setOpen] = useState(() => !profile?.pin || id === current);
  const [ask, setAsk] = useState<'name' | 'avatar' | 'pin' | 'remove' | undefined>();
  if (!profile) return null;
  const name = profileName(profile, shell.main);
  if (!open)
    return (
      <PinDialog
        title={shell.enter.replace('{name}', name)}
        check={profile.pin!}
        onDone={() => setOpen(true)}
        onClose={() => undefined}
        onCancel={() => nav.back()}
      />
    );
  const inUse = id === current;
  return (
    <Page header={{ title: name }} testID="settings-profile-page">
      <Group>
        <Line
          label={p.name}
          value={name}
          chevron
          focusKey="settings-profile-name"
          testID="settings-profile-name"
          onPress={() => setAsk('name')}
        />
        <Line
          label={p.avatar}
          chevron
          focusKey="settings-profile-avatar"
          testID="settings-profile-avatar"
          onPress={() => setAsk('avatar')}
        />
        <Line
          label={p.kids}
          note={inUse ? p.kidsInUse : p.kidsNote}
          checked={!!profile.kids}
          dim={inUse}
          focusKey="settings-profile-kids"
          testID="settings-profile-kids"
          onPress={() => {
            if (!inUse) profiles.edit(id, { kids: !profile.kids });
          }}
        />
        <Line
          label={profile.pin ? t.pinChange : t.pinSet}
          focusKey="settings-profile-pin"
          testID="settings-profile-pin"
          onPress={() => setAsk('pin')}
        />
        {profile.pin ? (
          <Line
            label={t.pinRemove}
            focusKey="settings-profile-pin-remove"
            testID="settings-profile-pin-remove"
            onPress={() => {
              profiles.edit(id, { pin: '' });
              toast(t.pinRemoved);
            }}
          />
        ) : null}
        {!inUse && count > 1 ? (
          <Line
            label={p.remove}
            focusKey="settings-profile-remove"
            testID="settings-profile-remove"
            onPress={() => setAsk('remove')}
          />
        ) : null}
      </Group>
      {ask === 'name' ? (
        <NameDialog
          id="profile-name"
          title={p.name}
          label={p.name}
          name={profile.name}
          onSave={(n) => profiles.edit(id, { name: n.slice(0, 40) })}
          onClose={() => setAsk(undefined)}
        />
      ) : ask === 'avatar' ? (
        <ProfileDialog
          title={p.avatar}
          confirm={t.save}
          profile={profile}
          testID="profile-avatar-dialog"
          onClose={() => setAsk(undefined)}
          onDone={(c) => {
            setAsk(undefined);
            chooseAvatar(profile, c.choice, c.photo);
          }}
        />
      ) : ask === 'pin' ? (
        <PinDialog
          title={t.pinNew}
          onDone={(pin) => {
            profiles.edit(id, { pin });
            toast(t.pinSaved, 'success');
          }}
          onClose={() => setAsk(undefined)}
        />
      ) : ask === 'remove' ? (
        <Confirm
          id="profile-remove"
          title={p.removeTitle.replace('{name}', name)}
          body={p.removeBody}
          confirm={t.removeGo}
          onConfirm={() => {
            nav.back();
            void removeProfile(id);
          }}
          onClose={() => setAsk(undefined)}
        />
      ) : null}
    </Page>
  );
}
