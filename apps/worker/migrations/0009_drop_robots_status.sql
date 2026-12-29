UPDATE feeds SET last_fetch_status = NULL, error_count = 0, last_error = NULL
WHERE last_fetch_status = 'robots-disallowed';
