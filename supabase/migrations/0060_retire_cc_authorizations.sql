-- Preserve authorization records and the original retirement timestamp.
-- The feature was installed outside the tracked migration history, so
-- fresh databases have neither the app row nor the functions.
update public.apps
set row_deleted_at = now()
where id = 'cc-authorizations'
  and builtin = 'ccAuthorizations'
  and row_deleted_at is null;

do $$
declare
  signature text;
begin
  foreach signature in array array[
    'public.get_cc_authorization_by_token(text)',
    'public.submit_cc_authorization(text,text,text,text,text,text,text,text)',
    'public.decrypt_cc_authorization(text)'
  ] loop
    if to_regprocedure(signature) is not null then
      execute format(
        'revoke execute on function %s from public, anon, authenticated',
        signature
      );
    end if;
  end loop;
end;
$$;
