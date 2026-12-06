// Staff create an account for a landowner. The landowner later claims it with a code sent to their phone.
import { adminClient, AppError, callerId, check, env, serveJson, text } from '../_shared/http.ts';

serveJson(async (body, req) => {
  const staff = await callerId(req);
  const admin = adminClient();
  const fullName = text(body.full_name);
  if (fullName.length < 2) throw new AppError('name_required');
  const phone: string = check(
    await admin.rpc('check_can_create_landowner', { p_staff: staff, p_phone: text(body.phone) }),
  );

  // The login uses an address built from the phone number. Nobody knows the random password.
  const { data, error } = await admin.auth.admin.createUser({
    email: `${phone}@${env('PHONE_LOGIN_DOMAIN')}`,
    password: crypto.randomUUID() + crypto.randomUUID().slice(0, 20),
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (error || !data.user) {
    if (error?.code === 'email_exists') throw new AppError('phone_in_use');
    throw error ?? new Error('The login was not created');
  }

  const id = data.user.id;
  try {
    check(await admin.rpc('register_staff_created', {
      p_staff: staff, p_user: id, p_full_name: fullName, p_phone: phone,
    }));
  } catch (e) {
    await admin.rpc('discard_new_profile', { p_user: id });
    await admin.auth.admin.deleteUser(id);
    throw e;
  }
  return { id };
});
