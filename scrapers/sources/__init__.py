"""Source adapters. Importing this package registers them with core.scraper_manager.

Only two kinds exist: generic formats an authorised source can supply (feeds/), and
retailer-specific adapters (canada/, usa/), which are written only after that retailer's
permission record is approved in the admin. None is approved today, so canada/ and usa/ are empty.
"""

from sources import feeds  # noqa: F401
