// Settings › Profiles: switch profile (the picker), the device's profiles and a new one; a profile's page (name, avatar
// or photo, kids, PIN, remove). A kids profile sees only Switch profile. A profile with a PIN asks it before its page opens,
// unless it is the one in use.
import { useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { useStrings } from '../../i18n';
import { nav } from '../../nav';
import { MAX_PROFILES, profiles, removeProfile, useProfile, useProfiles, type Profile } from '../../state';
import { Button, Dialog, Focusable, Icon, Line, Text, TextField, color, lineStyles, toast, useUi } from '../../ui';
import { Avatar, ProfileDialog } from '../../shell/Avatar';
import { PinDialog, ProfileMaker, profileName } from '../../shell/Profiles';
import { shellStrings } from '../../shell/strings';
import { Actions, Page, Section } from './controls';
import type { Go } from './Sources';
import type { SettingsStrings } from './strings';

export function ProfilesBody({ t, go }: { t: SettingsStrings; go: Go }): ReactElement {
  const u = useUi();
  const p = t.profiles;
  const main = useStrings(shellStrings).profiles.main;
  const list = useProfiles((s) => s.list);
  const me = useProfile();
  const [adding, setAdding] = useState(false);
  const st = lineStyles(u);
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
          {list.map((x) => (
            <Focusable
              key={x.id}
              focusKey={`settings-profile-${x.id}`}
              testID={`settings-profile-${x.id}`}
              label={profileName(x, main)}
              ringRadius={u.radius.panel}
              lift={false}
              style={st.line}
              onPress={() => go({ page: 'profile', id: x.id }, `settings-profile-${x.id}`)}
            >
              <Avatar profile={x} size={u.stacked ? 36 : u.px(56)} />
              <Text variant="body" numberOfLines={1} style={[st.lineText, { marginLeft: st.gap }]}>
                {profileName(x, main)}
              </Text>
              {x.pin ? <Icon name="lock" size={st.chevron} color={color.ash} /> : null}
              <Text variant="body" tone="ash" numberOfLines={1} style={{ marginLeft: st.gap }}>
                {x.id === me.id ? p.inUse : x.kids ? p.kids : ''}
              </Text>
              <Icon name="chevron-right" size={st.chevron} color={color.ash} />
            </Focusable>
          ))}
          {list.length < MAX_PROFILES ? (
            <Line
              icon="plus"
              label={p.add}
              focusKey="settings-profile-add"
              testID="settings-profile-add"
              onPress={() => setAdding(true)}
            />
          ) : null}
          <Text variant="caption" tone="ash" style={{ marginTop: st.gap }}>
            {p.note}
          </Text>
        </>
      )}
      {adding ? <ProfileMaker onClose={() => setAdding(false)} onMade={() => setAdding(false)} /> : null}
    </View>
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
        {...(profile.pin ? {} : { note: p.pinNote })}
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
      {ask === 'name' ? (
        <NameDialog
          t={t}
          title={p.name}
          name={profile.name}
          onSave={(n) => profiles.edit(id, { name: n })}
          onClose={() => setAsk(undefined)}
        />
      ) : ask === 'avatar' ? (
        <ProfileDialog
          title={p.avatar}
          confirm={t.save}
          profile={profile}
          askName={false}
          testID="profile-avatar-dialog"
          onClose={() => setAsk(undefined)}
          onDone={(c) => {
            setAsk(undefined);
            profiles.edit(id, { avatar: c.avatar });
            if (c.photo !== undefined) void profiles.setPhoto(id, c.photo ?? undefined);
          }}
        />
      ) : ask === 'pin' ? (
        <PinDialog
          title={t.pinNew}
          onDone={(pin) => {
            profiles.edit(id, { pin });
            toast(t.pinSaved);
          }}
          onClose={() => setAsk(undefined)}
        />
      ) : ask === 'remove' ? (
        <RemoveDialog t={t} profile={profile} name={name} onClose={() => setAsk(undefined)} />
      ) : null}
    </Page>
  );
}

function NameDialog({
  t,
  title,
  name,
  onSave,
  onClose,
}: {
  t: SettingsStrings;
  title: string;
  name: string;
  onSave(name: string): void;
  onClose(): void;
}): ReactElement {
  const [value, setValue] = useState(name);
  const save = (): void => {
    const v = value.trim();
    if (!v) return;
    onSave(v.slice(0, 40));
    onClose();
  };
  return (
    <Dialog title={title} focusKey="profile-name-dialog" onClose={onClose} testID="profile-name-dialog">
      <TextField
        label={t.profiles.name}
        value={value}
        onChangeText={setValue}
        autoFocus
        returnKeyType="done"
        focusKey="profile-name-input"
        testID="profile-name-input"
        onSubmit={save}
      />
      <Actions>
        <Button primary label={t.save} focusKey="profile-name-save" testID="profile-name-save" onPress={save} />
        <Button label={t.cancel} focusKey="profile-name-cancel" testID="profile-name-cancel" onPress={onClose} />
      </Actions>
    </Dialog>
  );
}

function RemoveDialog({
  t,
  profile,
  name,
  onClose,
}: {
  t: SettingsStrings;
  profile: Profile;
  name: string;
  onClose(): void;
}): ReactElement {
  const confirm = (): void => {
    onClose();
    nav.back();
    void removeProfile(profile.id);
  };
  return (
    <Dialog
      title={t.profiles.removeTitle.replace('{name}', name)}
      focusKey="profile-remove-dialog"
      initialFocus="profile-remove-cancel"
      onClose={onClose}
      testID="profile-remove-dialog"
    >
      <Text variant="body" tone="ash">
        {t.profiles.removeBody}
      </Text>
      <Actions top>
        <Button
          danger
          label={t.removeGo}
          focusKey="profile-remove-confirm"
          testID="profile-remove-confirm"
          onPress={confirm}
        />
        <Button label={t.cancel} focusKey="profile-remove-cancel" testID="profile-remove-cancel" onPress={onClose} />
      </Actions>
    </Dialog>
  );
}
