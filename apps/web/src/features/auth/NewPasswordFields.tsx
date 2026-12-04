import { useState } from 'react';
import { TextField } from '../../design-system/components/TextField.tsx';
import { PasswordGuidance } from './PasswordGuidance.tsx';

/** New password + confirmation, with live guidance. Submits as `name`. */
export function NewPasswordFields({
  name,
  label = 'New password',
}: {
  name: string;
  label?: string;
}) {
  const [password, setPassword] = useState('');
  return (
    <>
      <TextField
        label={label}
        name={name}
        type="password"
        autoComplete="new-password"
        isRequired
        revealable
        value={password}
        onChange={setPassword}
      />
      <PasswordGuidance password={password} />
      <TextField
        label="Confirm new password"
        name="confirmPassword"
        type="password"
        autoComplete="new-password"
        isRequired
        revealable
        validate={(value) =>
          value !== '' && value !== password ? 'The passwords do not match.' : null
        }
      />
    </>
  );
}
