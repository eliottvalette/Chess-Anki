begin;

drop table public.training_card_attempts;
drop table public.training_card_progress;
drop table public.deck_cards;
drop table public.opening_lines;
drop table public.decks;

alter table public.training_profiles rename to opening_profiles;
delete from public.opening_profiles;

commit;
