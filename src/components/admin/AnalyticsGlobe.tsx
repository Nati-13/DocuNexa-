'use client';

import React, { useId, useMemo } from 'react';
import { projectAnalyticsGlobeMarker } from '@/lib/analytics/globe';
import type { AnalyticsGlobeMarker } from '@/lib/analytics/globe';

interface AnalyticsGlobeProps {
  markers: readonly AnalyticsGlobeMarker[];
}

export default function AnalyticsGlobe({ markers }: AnalyticsGlobeProps) {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const clipId = 'docunexa-globe-clip-' + rawId;
  const oceanId = 'docunexa-globe-ocean-' + rawId;
  const titleId = 'docunexa-globe-title-' + rawId;
  const descriptionId = 'docunexa-globe-description-' + rawId;

  const projectedMarkers = useMemo(
    () => markers.flatMap((marker) => {
      const point = projectAnalyticsGlobeMarker(marker);
      return point ? [{ marker, point }] : [];
    }),
    [markers],
  );

  return (
    <div
      role="region"
      aria-label="Aggregated country-level visitor activity visualization"
      className="flex h-full w-full flex-col items-center justify-center gap-2 px-3 pb-2"
      data-testid="analytics-globe"
      data-marker-count={markers.length}
    >
      <svg
        viewBox="0 0 640 420"
        role="img"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="h-full max-h-[360px] w-full select-none"
        preserveAspectRatio="xMidYMid meet"
      >
        <title id={titleId}>Aggregated country-level visitor activity</title>
        <desc id={descriptionId}>
          Local vector globe showing approximate country-centroid markers sized by aggregate visitor totals.
          No individual visitors, IP addresses or exact visitor locations are shown.
        </desc>
        <defs>
          <radialGradient id={oceanId} cx="34%" cy="27%" r="76%">
            <stop offset="0%" stopColor="#17466c" />
            <stop offset="58%" stopColor="#0b2948" />
            <stop offset="100%" stopColor="#061629" />
          </radialGradient>
          <clipPath id={clipId}>
            <circle cx="320" cy="210" r="160" />
          </clipPath>
        </defs>

        <circle cx="320" cy="210" r="167" fill="none" stroke="#245579" strokeWidth="1" opacity="0.45" />
        <circle cx="320" cy="210" r="160" fill={'url(#' + oceanId + ')'} stroke="#5b9ac2" strokeWidth="1.5" />

        <g clipPath={'url(#' + clipId + ')'}>
          <g fill="none" stroke="#73a9ca" strokeWidth="0.8" opacity="0.23">
            <ellipse cx="320" cy="210" rx="54" ry="160" />
            <ellipse cx="320" cy="210" rx="108" ry="160" />
            <ellipse cx="320" cy="210" rx="145" ry="160" />
            <ellipse cx="320" cy="210" rx="160" ry="40" />
            <ellipse cx="320" cy="210" rx="160" ry="82" />
            <ellipse cx="320" cy="210" rx="160" ry="122" />
            <path d="M160 210 H480" />
          </g>
          <g
            fill="rgb(var(--muted))"
            fillOpacity="0.26"
            stroke="rgb(var(--surface))"
            strokeOpacity="0.36"
            strokeWidth="1.1"
            strokeLinejoin="round"
          >
            <path d="M192 112 L210 93 231 91 246 101 267 99 286 111 294 127 281 139 269 141 261 157 245 163 231 178 214 171 205 155 189 148 181 131Z" />
            <path d="M259 184 L277 193 287 214 282 235 293 252 283 270 275 294 263 318 252 299 251 277 240 254 244 231 235 211 242 193Z" />
            <path d="M310 111 L326 98 345 100 356 112 374 109 389 118 405 111 426 118 445 111 466 125 485 127 499 141 489 153 469 151 455 162 436 156 419 168 401 158 387 166 370 153 355 157 343 144 326 147 314 132Z" />
            <path d="M355 166 L372 158 389 165 397 181 391 199 383 212 379 237 365 254 352 238 346 218 337 201 342 184Z" />
            <path d="M436 239 L454 232 473 239 486 251 479 264 460 267 445 257Z" />
            <path d="M198 184 L209 177 218 185 214 197 204 199Z" />
          </g>
          <g fill="none" stroke="#9bd0e7" strokeWidth="0.65" opacity="0.14">
            <path d="M189 210 C225 178 265 164 320 164 C374 164 416 178 451 210" />
            <path d="M189 210 C225 242 265 256 320 256 C374 256 416 242 451 210" />
          </g>

          {projectedMarkers.map(({ marker, point }) => {
            const markerRadius = Math.min(
              6.5,
              3.2 + Math.log10(Math.max(1, marker.uniqueVisitors)) * 0.75,
            );
            return (
              <g
                key={marker.countryCode}
                transform={'translate(' + point.x.toFixed(2) + ' ' + point.y.toFixed(2) + ')'}
                data-country-code={marker.countryCode}
              >
                <circle
                  className="dnx-analytics-globe-halo"
                  r={markerRadius * 2.4}
                  fill="rgb(var(--accent))"
                  opacity={0.13 + point.depth * 0.11}
                />
                <circle
                  r={markerRadius}
                  fill="rgb(var(--accent))"
                  stroke="rgb(var(--accent-fg))"
                  strokeWidth="1"
                  opacity={0.72 + point.depth * 0.28}
                >
                  <title>
                    {marker.countryName + ' (' + marker.countryCode + '): ' +
                      marker.uniqueVisitors + ' aggregate visitors, ' +
                      marker.pageViews + ' page views'}
                  </title>
                </circle>
              </g>
            );
          })}
        </g>

        <circle cx="320" cy="210" r="160" fill="none" stroke="rgb(var(--muted))" strokeWidth="1.2" opacity="0.72" />
        <path d="M180 135 A160 160 0 0 1 420 98" fill="none" stroke="rgb(var(--surface))" strokeWidth="1.2" opacity="0.2" strokeLinecap="round" />
      </svg>

      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[10px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-accent" aria-hidden="true" />
          Approximate country centroid
        </span>
        <span>{projectedMarkers.length} visible on this side</span>
      </div>

      {markers.length === 0 ? (
        <p className="text-xs text-muted text-center" role="status" aria-live="polite">
          No supported country aggregates are available for this period. The country metrics and ranking table remain available below.
        </p>
      ) : projectedMarkers.length === 0 ? (
        <p className="text-xs text-muted text-center" role="status" aria-live="polite">
          No country aggregates are visible on this side of the globe. Use the country metrics and ranking table below.
        </p>
      ) : null}
    </div>
  );
}
