# Supabase setup

Apply the migrations in order. Migration `0016_remove_training_decks.sql` removes the obsolete deck tables, deletes Train profiles and their dependent progress, and renames the now empty profile table to `opening_profiles`. Public Lines browsing continues to use Chess.com games.

```sh
npm run supabase:apply-migration -- supabase/migrations/0016_remove_training_decks.sql
npm run supabase:smoke
```

`supabase:apply-migration` needs `SUPABASE_DB_URL` or `SUPABASE_DB_PASSWORD`. The full `supabase:migrate` command resets all app tables and requires `--confirm-destructive`; do not use it to apply this migration to an existing project.
