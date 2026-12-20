/** Sends each person to the right place: sign in, finish the profile, or their introductions. */

import { Redirect } from 'expo-router';
import { useEffect, useRef } from 'react';

import { Body, Button, Loading, Screen, Title } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useSession } from '../lib/session';

export default function Gate() {
  const { ready, signedIn } = useAuth();
  const { me, error, setMe, refresh } = useSession();
  const creating = useRef(false);

  // A new account has no profile yet: start a draft, then onboarding takes over.
  useEffect(() => {
    if (signedIn && me === null && !creating.current) {
      creating.current = true;
      api.createMe().then(setMe).catch(() => refresh()).finally(() => { creating.current = false; });
    }
  }, [signedIn, me, setMe, refresh]);

  if (!ready) return <Loading />;
  if (!signedIn) return <Redirect href="/sign-in" />;
  if (error) {
    return (
      <Screen>
        <Title>We couldn’t load HardLaunch</Title>
        <Body muted style={{ marginBottom: 20 }}>{error}</Body>
        <Button label="Try again" onPress={refresh} />
      </Screen>
    );
  }
  if (!me) return <Loading />;
  if (me.profile.status !== 'complete') return <Redirect href="/onboarding" />;
  return <Redirect href="/introductions" />;
}
