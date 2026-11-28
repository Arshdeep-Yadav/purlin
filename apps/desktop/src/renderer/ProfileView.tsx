import { useEffect, useState } from 'react';
import { AI_PROVIDERS, type Profile } from '../shared';

const ICONS = [
  { id: 'fi-h', label: 'Tile' },
  { id: 'fi-a', label: 'Cantilever' },
  { id: 'fi-b', label: 'Joint' },
  { id: 'fi-c', label: 'Span' },
  { id: 'fi-e', label: 'Load path' },
  { id: 'fi-f', label: 'Crossing' },
  { id: 'fi-g', label: 'Bracket' },
  { id: 'fi-9', label: 'Key' },
  { id: 'fi-10', label: 'Truss' },
];

export function ProfileView() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void window.purlin.profile().then(setProfile).catch(() => undefined);
  }, []);

  if (!profile) return <div className="empty"><p>No profile is available.</p></div>;

  const update = (patch: Partial<Profile>) => { setProfile({ ...profile, ...patch }); setSaved(false); };
  const save = () => {
    void window.purlin.saveProfile(profile).then((value) => { setProfile(value); setSaved(true); });
  };

  return (
    <div className="profile-view">
      <div className="page-head">
        <div><h1>Profile</h1><p>Your local identity and preferences. Nothing here is sent anywhere.</p></div>
        {saved && <span className="pill">Saved</span>}
      </div>

      <section className="profile-card">
        <div className="profile-avatar" data-purlin-id="profile-avatar" aria-label="Profile icon">
          <svg width="40" height="40" aria-hidden="true"><use href={`./icons/feature-icons.svg#${profile.avatarIcon}`} /></svg>
        </div>
        <div className="profile-fields">
          <label>Display name
            <input data-purlin-id="profile-name" value={profile.displayName} onChange={(event) => update({ displayName: event.target.value })} />
          </label>
          <label>Role
            <input data-purlin-id="profile-role" value={profile.role} onChange={(event) => update({ role: event.target.value })} placeholder="Builder, reviewer, facilitator…" />
          </label>
          <label>Timezone
            <input data-purlin-id="profile-timezone" value={profile.timezone} onChange={(event) => update({ timezone: event.target.value })} />
          </label>
          <label>Preferred LLM provider
            <select data-purlin-id="profile-provider" value={profile.providerId} onChange={(event) => update({ providerId: event.target.value })}>
              {AI_PROVIDERS.map((provider) => (
                <option key={provider.id} value={provider.id}>{provider.label} · {provider.kind}</option>
              ))}
            </select>
          </label>
          <button data-purlin-id="profile-save" onClick={save}>Save profile</button>
        </div>
      </section>

      <section className="profile-icons">
        <div className="ai-head">Choose an icon</div>
        <div className="icon-grid">
          {ICONS.map((icon) => (
            <button
              key={icon.id}
              className={profile.avatarIcon === icon.id ? 'icon-choice active' : 'icon-choice'}
              data-purlin-id={`icon-${icon.id}`}
              aria-label={icon.label}
              onClick={() => update({ avatarIcon: icon.id })}
            >
              <svg width="22" height="22" aria-hidden="true"><use href={`./icons/feature-icons.svg#${icon.id}`} /></svg>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
