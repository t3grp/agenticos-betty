-- The Notes / journey feature (039_journey_notes) was removed together with the
-- abandoned BETTY_STORYLINE_NAV UI; nothing reads or writes these tables any
-- more. Prod held 1 move-state row (a test click) and 0 pins when checked
-- 2026-10-08. Also clears the notes:<actor>:<country> state_version scope keys.
drop index if exists betty_workforce.journey_note_pins_owner_idx;
drop table if exists betty_workforce.journey_note_pins;
drop table if exists betty_workforce.journey_note_move_state;
-- state_version (031) is not in the default migration list, so prod has no
-- such table; an unguarded delete failed the 2026-10-08 deploy (42P01) and
-- kept the release from starting.
do $$
begin
  if to_regclass('betty_workforce.state_version') is not null then
    delete from betty_workforce.state_version where scope_key like 'notes:%';
  end if;
end
$$;
