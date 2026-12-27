// Settings › Profiles: switch profile (the picker), the device's profiles and a new one (its first run, ending in its
// Home); a profile's page (name, avatar or photo, kids, PIN, remove). A kids profile sees only Switch profile. A profile with a PIN asks it before its page opens,
// unless it is the one in use.
import { useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { useStrings } from '../../i18n';
import { nav } from '../../nav';
import {
  MAX_PROFILES,
  PROFILE_NAME_MAX,
  profiles,
  removeProfile,
  startProfile,
  useProfile,
  useProfiles,
} from '../../state';
import { Button, Group, Icon, Line, lineStyles, toast, usePalette, useUi, Confirm, NameDialog } from '../../ui';
import { Avatar, ProfileDialog, chooseAvatar, profileName } from '../../shell/Avatar';
import { PinDialog } from '../../shell/Profiles';
import { shellStrings } from '../../shell/strings';
import { Page } from './controls';
import type { Go } from './Sources';
import type { SettingsStrings } from './strings';

export function ProfilesBody({ t, go, keep }: { t: SettingsStrings; go: Go; keep(focus: string): void }): ReactElement {
  const u = useUi();
  const p = t.profiles;
  const shell = useStrings(shellStrings).profiles;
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
          <Group>
            {list.map((x) => (
              <Line
                key={x.id}
                lead={<Avatar profile={x} size={u.size(36, 56)} />}
                label={profileName(x, shell.main)}
                value={x.id === me.id ? p.inUse : x.kids ? shell.kids : undefined}
                tail={x.pin ? <Lock /> : undefined}
                chevron
                focusKey={`settings-profile-${x.id}`}
                testID={`settings-profile-${x.id}`}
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

/** On a line's end: the profile asks its PIN. */
function Lock(): ReactElement {
  const u = useUi();
  return <Icon name="lock" size={lineStyles(u).chevron} color={usePalette().ash} />;
}

/** A profile's page. One with a PIN that is not in use asks for it first (Cancel goes back). */
export function ProfilePage({ t, id }: { t: SettingsStrings; id: string }): ReactElement | null {
  const u = useUi();
  const p = t.profiles;
  const shell = useStrings(shellStrings).profiles;
  const profile = useProfiles((s) => s.list.find((x) => x.id === id));
  const current = useProfiles((s) => s.current);
  const count = useProfiles((s) => s.list.length);
  const [open, setOpen] = useState(() => !profile?.pin || id === current);
  const [ask, setAsk] = useState<'name' | 'avatar' | 'pin' | 'no-pin' | 'remove' | undefined>();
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
          tail={<Avatar profile={profile} size={u.size(32, 52)} />}
          chevron
          focusKey="settings-profile-avatar"
          testID="settings-profile-avatar"
          onPress={() => setAsk('avatar')}
        />
        {/* Never the one in use: a kids profile could not turn itself back. */}
        {inUse ? null : (
          <Line
            label={p.kids}
            note={p.kidsNote}
            checked={!!profile.kids}
            focusKey="settings-profile-kids"
            testID="settings-profile-kids"
            onPress={() => profiles.edit(id, { kids: !profile.kids })}
          />
        )}
        <Line
          label={profile.pin ? t.pinChange : t.pinSet}
          chevron
          focusKey="settings-profile-pin"
          testID="settings-profile-pin"
          onPress={() => setAsk('pin')}
        />
        {profile.pin ? (
          <Line
            label={t.pinRemove}
            focusKey="settings-profile-pin-remove"
            testID="settings-profile-pin-remove"
            onPress={() => setAsk('no-pin')}
          />
        ) : null}
      </Group>
      {!inUse && count > 1 ? (
        <View style={{ marginTop: u.size(24, 48), alignItems: u.stacked ? 'stretch' : 'flex-start' }}>
          <Button
            label={p.remove}
            focusKey="settings-profile-remove"
            testID="settings-profile-remove"
            onPress={() => setAsk('remove')}
          />
        </View>
      ) : null}
      {ask === 'name' ? (
        <NameDialog
          id="profile-name"
          title={p.name}
          label={p.name}
          name={profile.name}
          onSave={(n) => profiles.edit(id, { name: n.slice(0, PROFILE_NAME_MAX) })}
          onClose={() => setAsk(undefined)}
        />
      ) : ask === 'avatar' ? (
        <ProfileDialog
          profile={profile}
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
      ) : ask === 'no-pin' ? (
        <Confirm
          id="profile-pin-remove"
          title={t.pinRemoveTitle}
          confirm={t.removeGo}
          onConfirm={() => {
            profiles.edit(id, { pin: '' });
            toast(t.pinRemoved);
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
