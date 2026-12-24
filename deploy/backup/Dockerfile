FROM postgres:16-alpine
COPY backup.sh restore.sh loop.sh /usr/local/bin/
RUN chmod 755 /usr/local/bin/*.sh
ENTRYPOINT []
CMD ["loop.sh"]
