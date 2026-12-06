// Lets a landowner claim an account that staff created. It needs a code sent to their phone.
import { adminClient, AppError, check, serveJson, text } from '../_shared/http.ts';

serveJson(async (body) => {
  const admin = adminClient();
  const phone = text(body.phone);

  if (body.action === 'request') {
    // The reply is the same whether or not the number has an account.
    check(await admin.rpc('request_activation', { p_phone: phone }));
    return { ok: true };
  }

  if (body.action === 'complete') {
    const password = typeof body.password === 'string' ? body.password : '';
    // Supabase's password hashing uses at most 72 bytes.
    if (password.length < 8 || new TextEncoder().encode(password).length > 72) throw new AppError('weak_password');
    const id: string | null = check(
      await admin.rpc('complete_activation', { p_phone: phone, p_code: text(body.code) }),
    );
    if (!id) throw new AppError('wrong_code');
    const { error } = await admin.auth.admin.updateUserById(id, { password });
    if (error) {
      await admin.rpc('undo_activation', { p_user: id });
      if (error.code === 'weak_password') throw new AppError('weak_password');
      throw error;
    }
    return { ok: true };
  }

  throw new AppError('invalid_value');
});
