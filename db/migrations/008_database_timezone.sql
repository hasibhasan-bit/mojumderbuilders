-- Business dates follow Bangladesh time. Setting it on the database (not only per connection)
-- keeps it right through connection poolers such as Neon's, which drop per-connection settings.
do $$
begin
  execute format('alter database %I set timezone to %L', current_database(), 'Asia/Dhaka');
end $$;
