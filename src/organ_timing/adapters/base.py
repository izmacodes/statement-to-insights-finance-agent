"""Abstract base class for external system adapters."""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import Iterable

from organ_timing.models import Event


class Adapter(ABC):
    """Shared interface for source adapters that normalize external records into Events."""

    @abstractmethod
    def poll(self) -> Iterable[Event]:
        """Poll the underlying source and yield or return normalized Event instances."""
