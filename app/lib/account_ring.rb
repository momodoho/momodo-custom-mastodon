# frozen_string_literal: true

# Manages the multi-account "ring": a browser-bound, signed, HttpOnly cookie
# holding the list of session_ids the current browser is logged into.
#
# Each session_id maps to a SessionActivation -> user -> OAuth access token, so
# the ring re-uses Mastodon's existing per-session machinery untouched. Only the
# *active* session (`_session_id`) sources the token embedded for the SPA.
#
# The cookie is signed, so the client cannot forge it: a session_id can only end
# up in the ring by actually logging into that account on this browser. Works
# with both controller cookie jars (`cookies`) and Warden's (`warden.cookies`).
module AccountRing
  COOKIE = '_session_ids'

  # How many accounts one browser can hold (a cookie is limited to 4KB).
  LIMIT = 20

  module_function

  def read(cookies)
    JSON.parse(cookies.signed[COOKIE].presence || '[]')
  rescue JSON::ParserError, TypeError
    []
  end

  def write(cookies, ids)
    # Drop dead sessions first, so they can't push live accounts out of the ring.
    live = SessionActivation.where(session_id: ids).pluck(:session_id)

    cookies.signed[COOKIE] = {
      value: (ids.uniq & live).last(LIMIT).to_json,
      expires: 1.year.from_now,
      httponly: true,
      same_site: :lax,
    }
  end

  def add(cookies, id)
    return if id.blank?

    ids = read(cookies)

    # Only write on an actual change: a cookie re-sent with every response lets a
    # slow response from before a login/switch overwrite the newer ring.
    write(cookies, ids + [id]) unless ids.include?(id)
  end

  def remove(cookies, id)
    ids = read(cookies)

    write(cookies, ids - [id]) if ids.include?(id)
  end

  # Extend the cookie's lifetime without changing its contents.
  def refresh(cookies)
    write(cookies, read(cookies))
  end

  # This browser's usable session for `user`, if it already has one. A session
  # whose token was revoked is not usable: signing in again must replace it.
  def session_id_for(cookies, user)
    user.session_activations.where(session_id: read(cookies)).includes(:access_token)
      .reverse_order.find { |session| session.access_token&.accessible? }&.session_id
  end

  def clear(cookies)
    cookies.delete(COOKIE)
  end
end
