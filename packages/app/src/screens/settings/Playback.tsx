// Settings › Playback, as ARVIO's: the automatic pick's lowest and highest quality and largest file, and the quality
// filters that hide matching sources on this device (play/pick.ts). A source picked by hand ignores the limits.
import { useRef, useState, type ReactElement } from 'react';
import { Button, Dialog, Line, TextField, type TextFieldHandle } from '../../ui';
import { settings, useSettings } from '../../state';
import { FILTER_PRESETS, QUALITY_STEPS, SIZE_STEPS_GB, patternOf, type QualityFilter } from '../../play/pick';
import { Actions, ChoiceSheet, Section, type ChoiceOption } from './controls';
import type { SettingsStrings } from './strings';

type Limit = 'autoMinQuality' | 'autoMaxQuality' | 'autoMaxSizeGb';
const NOTE: Record<Limit, 'minQualityNote' | 'maxQualityNote' | 'maxSizeNote'> = {
  autoMinQuality: 'minQualityNote',
  autoMaxQuality: 'maxQualityNote',
  autoMaxSizeGb: 'maxSizeNote',
};

const qualityName = (v: number, none: string): string => (!v ? none : v >= 2160 ? '4K' : `${v}p`);
const sizeName = (v: number, none: string): string => (v ? `${v} GB` : none);

export function AutoPick({ t }: { t: SettingsStrings }): ReactElement {
  const min = useSettings((s) => s.autoMinQuality);
  const max = useSettings((s) => s.autoMaxQuality);
  const size = useSettings((s) => s.autoMaxSizeGb);
  const [open, setOpen] = useState<Limit | undefined>();
  const choices: Record<Limit, { title: string; options: ChoiceOption[]; value: number }> = {
    // The lowest never above the highest (ARVIO).
    autoMinQuality: {
      title: t.minQuality,
      options: QUALITY_STEPS.filter((v) => !max || v <= max).map((v) => ({
        value: String(v),
        label: qualityName(v, t.anyQuality),
      })),
      value: min,
    },
    autoMaxQuality: {
      title: t.maxQuality,
      options: QUALITY_STEPS.map((v) => ({ value: String(v), label: qualityName(v, t.noLimit) })),
      value: max,
    },
    autoMaxSizeGb: {
      title: t.maxSize,
      options: SIZE_STEPS_GB.map((v) => ({ value: String(v), label: sizeName(v, t.noLimit) })),
      value: size,
    },
  };
  const line = (name: Limit, shown: string): ReactElement => (
    <Line
      label={choices[name].title}
      note={t[NOTE[name]]}
      value={shown}
      chevron
      focusKey={`settings-${name}`}
      testID={`settings-${name}`}
      onPress={() => setOpen(name)}
    />
  );
  const c = open && choices[open];
  return (
    <>
      <Section label={t.autoPick} note={t.autoPickNote} />
      {line('autoMinQuality', qualityName(min, t.anyQuality))}
      {line('autoMaxQuality', qualityName(max, t.noLimit))}
      {line('autoMaxSizeGb', sizeName(size, t.noLimit))}
      {open && c ? (
        <ChoiceSheet
          title={c.title}
          options={c.options}
          value={String(c.value)}
          onPick={(v) => {
            const n = Number(v);
            // A highest quality under the lowest brings the lowest down with it.
            if (open === 'autoMaxQuality' && n && min > n) settings.update({ autoMaxQuality: n, autoMinQuality: n });
            else settings.update({ [open]: n });
          }}
          onClose={() => setOpen(undefined)}
        />
      ) : null}
    </>
  );
}

/** One filter to add (`filter` undefined) or change. */
function FilterDialog({
  t,
  filter,
  onClose,
}: {
  t: SettingsStrings;
  filter?: QualityFilter;
  onClose(): void;
}): ReactElement {
  const [name, setName] = useState(filter?.name ?? '');
  const [pattern, setPattern] = useState(filter?.pattern ?? '');
  const [bad, setBad] = useState(false);
  const patternField = useRef<TextFieldHandle>(null);
  const list = (): QualityFilter[] => settings.getState().qualityFilters;
  const put = (f: QualityFilter): void => {
    const all = list();
    settings.update({
      qualityFilters: all.some((x) => x.id === f.id) ? all.map((x) => (x.id === f.id ? f : x)) : [...all, f],
    });
  };
  const save = (): void => {
    if (!patternOf(pattern)) {
      setBad(true);
      return;
    }
    const id = filter?.id ?? `f-${Date.now().toString(36)}`;
    put({ id, name: name.trim() || pattern.trim(), pattern: pattern.trim(), on: filter?.on ?? true });
    onClose();
  };
  return (
    <Dialog
      title={filter ? t.editFilter : t.addFilter}
      focusKey="settings-filter-dialog"
      onClose={onClose}
      testID="settings-filter-dialog"
    >
      {filter ? null : (
        <Actions>
          {FILTER_PRESETS.map((p, i) => (
            <Button
              key={p.name}
              label={t.presets[i]!}
              focusKey={`settings-filter-preset-${i}`}
              testID={`settings-filter-preset-${i}`}
              onPress={() => {
                setName(t.presets[i]!);
                setPattern(p.pattern);
                setBad(false);
              }}
            />
          ))}
        </Actions>
      )}
      <TextField
        label={t.filterName}
        value={name}
        onChangeText={setName}
        next={() => patternField.current?.focus()}
        focusKey="settings-filter-name"
        testID="settings-filter-name"
      />
      <TextField
        ref={patternField}
        label={t.filterPattern}
        value={pattern}
        onChangeText={(v) => {
          setPattern(v);
          setBad(false);
        }}
        error={bad ? t.filterBad : undefined}
        then="settings-filter-save"
        focusKey="settings-filter-pattern"
        testID="settings-filter-pattern"
      />
      <Actions top>
        <Button primary label={t.save} focusKey="settings-filter-save" testID="settings-filter-save" onPress={save} />
        {filter ? (
          <Button
            label={filter.on ? t.turnOff : t.turnOn}
            focusKey="settings-filter-toggle"
            testID="settings-filter-toggle"
            onPress={() => {
              put({ ...filter, on: !filter.on });
              onClose();
            }}
          />
        ) : null}
        {filter ? (
          <Button
            label={t.deleteFilter}
            focusKey="settings-filter-delete"
            testID="settings-filter-delete"
            onPress={() => {
              settings.update({ qualityFilters: list().filter((x) => x.id !== filter.id) });
              onClose();
            }}
          />
        ) : null}
        <Button label={t.cancel} focusKey="settings-filter-cancel" testID="settings-filter-cancel" onPress={onClose} />
      </Actions>
    </Dialog>
  );
}

export function QualityFilters({ t }: { t: SettingsStrings }): ReactElement {
  const filters = useSettings((s) => s.qualityFilters);
  const [edit, setEdit] = useState<{ filter?: QualityFilter } | undefined>();
  return (
    <>
      <Section label={t.filters} />
      {filters.map((f, i) => (
        <Line
          key={f.id}
          label={f.name}
          note={f.pattern}
          value={f.on ? t.filterOn : t.filterOff}
          chevron
          focusKey={`settings-filter-${i}`}
          testID={`settings-filter-${i}`}
          onPress={() => setEdit({ filter: f })}
        />
      ))}
      <Line
        label={t.addFilter}
        note={t.addFilterNote}
        icon="plus"
        focusKey="settings-filter-add"
        testID="settings-filter-add"
        onPress={() => setEdit({})}
      />
      {edit ? <FilterDialog t={t} filter={edit.filter} onClose={() => setEdit(undefined)} /> : null}
    </>
  );
}
