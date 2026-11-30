"""Registry of source adapters, keyed like the API's `ADAPTERS` (backend/src/modules/sources)."""

from core.base_scraper import BaseCollector, RunContext

_ADAPTERS: dict[str, type[BaseCollector]] = {}


def register[T: type[BaseCollector]](adapter: T) -> T:
    if adapter.key in _ADAPTERS:
        raise ValueError(f"Adapter {adapter.key!r} is registered twice")
    _ADAPTERS[adapter.key] = adapter
    return adapter


def adapter_keys() -> list[str]:
    _load_adapters()
    return sorted(_ADAPTERS)


def create_collector(context: RunContext) -> BaseCollector:
    _load_adapters()
    key = context.claimed.source.adapter_key
    adapter = _ADAPTERS.get(key)
    if adapter is None:
        raise LookupError(f"This collector has no adapter {key!r}")
    if context.claimed.source.collection_method not in adapter.methods:
        raise LookupError(f"Adapter {key!r} cannot be used for {context.claimed.source.collection_method}")
    return adapter(context)


def _load_adapters() -> None:
    # Importing the package registers its adapters. Only adapters for approved sources exist.
    import sources  # noqa: F401
