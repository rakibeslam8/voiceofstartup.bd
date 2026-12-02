-- 2 Dec 2026: machine-translated Bangla titles / summaries / text kept Latin digits ("১৯টি দেশ" next to "13", "44", "14,000", "26").
-- This adds:
--   _bn_digits_text(text)   turns Latin digits 0-9 into Bangla digits ০-৯, line by line, ONLY on lines that contain Bangla letters.
--   trg_bn_digits()    runs it on every insert / update of title_bn, excerpt_bn, body_bn, image_alt_bn (imports, translation, admin editor).
-- (named _bn_digits_text because a number-only _bn_digits(integer) already exists)
-- Protected (left exactly as they are): web links and the (...) part of markdown links, e-mail addresses, <html tags>, &#39; entities,
--   words that mix letters and digits (5G, COVID-19, Q3, B2B, GPT-4o, 10x), and a numbered-list marker at the start of a line ("1. ").
-- English lines / English columns are never touched. Running it twice changes nothing.
create or replace function public._bn_digits_text(t text) returns text language plpgsql immutable set search_path = public as $$
declare
  pat constant text := '(https?://[^[:space:])<>"]+|www\.[^[:space:])<>"]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|<[^>]*>|&#[0-9]+;|\]\([^)]*\)|[A-Za-z][A-Za-z0-9_.-]*[0-9][A-Za-z0-9_.-]*|[0-9][0-9.,_-]*[A-Za-z][A-Za-z0-9_.-]*)';
  lines text[]; ln text; src text; pre text; piece text; k int; i int;
begin
  if t is null or t !~ '[0-9]' or t !~ '[ঀ-৿]' then return t; end if;
  lines := string_to_array(t, E'\n');
  for i in 1 .. coalesce(array_length(lines, 1), 0) loop
    ln := lines[i];
    if ln ~ '[0-9]' and ln ~ '[ঀ-৿]' then
      pre := '';
      if ln ~ '^[ \t]*[0-9]+[.)][ \t]' then
        pre := (regexp_match(ln, '^[ \t]*[0-9]+[.)]'))[1];
        ln := substr(ln, length(pre) + 1);
      end if;
      src := ln;
      k := 0;
      for piece in select p from (select distinct m[1] p from regexp_matches(src, pat, 'g') m) q order by length(p) desc, p loop
        ln := replace(ln, piece, chr(57344 + k));
        k := k + 1;
      end loop;
      ln := translate(ln, '0123456789', '০১২৩৪৫৬৭৮৯');
      k := 0;
      for piece in select p from (select distinct m[1] p from regexp_matches(src, pat, 'g') m) q order by length(p) desc, p loop
        ln := replace(ln, chr(57344 + k), piece);
        k := k + 1;
      end loop;
      lines[i] := pre || ln;
    end if;
  end loop;
  return array_to_string(lines, E'\n');
end $$;
revoke all on function public._bn_digits_text(text) from public, anon, authenticated;

-- security definer + fixed search_path: the signed-in owner saving in the admin editor must be able to run it (see update 50)
create or replace function public.trg_bn_digits() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.title_bn     := public._bn_digits_text(new.title_bn);
  new.excerpt_bn   := public._bn_digits_text(new.excerpt_bn);
  new.body_bn      := public._bn_digits_text(new.body_bn);
  new.image_alt_bn := public._bn_digits_text(new.image_alt_bn);
  return new;
end $$;
revoke all on function public.trg_bn_digits() from public, anon, authenticated;
-- named so it runs AFTER trg_strip_datelines (alphabetical order)
drop trigger if exists trg_text_digits_bn on public.posts;
create trigger trg_text_digits_bn before insert or update of title_bn, excerpt_bn, body_bn, image_alt_bn on public.posts for each row execute function public.trg_bn_digits();
