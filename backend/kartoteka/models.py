from django.contrib.auth.models import User
from django.db import models


def empty_library():
    return {'entries': {}, 'hardware': {}}


class Library(models.Model):
    owner = models.OneToOneField(User, on_delete=models.CASCADE)
    revision = models.PositiveBigIntegerField(default=0)
    library = models.JSONField(default=empty_library)
    recovery = models.CharField(max_length=64, blank=True)
    steam_id = models.CharField(max_length=17, blank=True)
    steam_synced_at = models.DateTimeField(null=True, blank=True)


class Identity(models.Model):
    provider = models.CharField(max_length=16)
    subject = models.CharField(max_length=255)
    owner = models.ForeignKey(User, on_delete=models.CASCADE)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['provider', 'subject'], name='provider_subject')]


class Flow(models.Model):
    state = models.CharField(primary_key=True, max_length=64)
    session = models.CharField(max_length=64)
    provider = models.CharField(max_length=16)
    verifier = models.CharField(max_length=128)
    nonce = models.CharField(max_length=64)
    expires = models.DateTimeField(db_index=True)


class Attempt(models.Model):
    key = models.CharField(primary_key=True, max_length=64)
    count = models.PositiveIntegerField(default=0)
    expires = models.DateTimeField(db_index=True)
