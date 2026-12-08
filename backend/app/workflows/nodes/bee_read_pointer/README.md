# bee.read_pointer

Reads the active revision of the BEE sync table (the `content_revision` of the pointer record).
Output: `revision`, empty before the first import. Writes nothing. The BEE graph reads it before the
intake, to snapshot what the run is planned against, and again before the promotion.
