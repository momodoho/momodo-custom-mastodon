# frozen_string_literal: true

# Manages switching between, and signing out of, the multiple accounts a single
# browser is logged into (the "account ring"). Adding an account is handled by
# the regular login form in `add` mode (see Auth::SessionsController).
class Auth::AccountSessionsController < ApplicationController
  before_action :authenticate_user!

  # Switch the active account to another account already in this browser's ring.
  def switch
    target = ring_sessions_for(params[:id]).first

    # Its session was revoked (e.g. password change): the client has to ask for
    # the password again rather than pretend the switch worked.
    return head 404 if target.nil?

    activate(target)

    head 204
  end

  # Remove a single account from the ring and revoke its session. If it was the
  # active account, fall back to another account in the ring (or full logout).
  def remove
    targets    = ring_sessions_for(params[:id])
    was_active = targets.any? { |target| target.session_id == current_session&.session_id }

    targets.each do |target|
      target.destroy! # deactivates the SessionActivation + its access token
      AccountRing.remove(cookies, target.session_id)
    end

    activate_remaining_or_logout if was_active

    head 204
  end

  # Sign out of every account in the ring at once.
  def remove_all
    SessionActivation.where(session_id: AccountRing.read(cookies)).destroy_all
    AccountRing.clear(cookies)
    sign_out(current_user)

    head 204
  end

  private

  # Resolve a public account id to *this browser's* ring sessions, newest first.
  # The ring cookie is signed, so only genuinely-authenticated accounts resolve.
  def ring_sessions_for(account_id)
    ring_sessions.select { |session| session.user&.account&.id&.to_s == account_id.to_s }
  end

  def ring_sessions
    ids = AccountRing.read(cookies)

    SessionActivation.where(session_id: ids).includes(user: :account).sort_by { |session| -ids.index(session.session_id) }
  end

  def activate(activation)
    # Point the active-session cookie at the target before re-authenticating, so
    # the Warden after_set_user hook keeps the target's existing session/token
    # instead of minting a new one. `auth_id` is the hook's documented fallback.
    cookies.signed['_session_id'] = cookie_options(activation.session_id)
    request.session[:auth_id] = activation.session_id
    sign_in(activation.user, force: true)
  end

  def activate_remaining_or_logout
    next_session = ring_sessions.first

    if next_session
      activate(next_session)
    else
      AccountRing.clear(cookies)
      sign_out(current_user)
    end
  end

  def cookie_options(value)
    { value: value, expires: 1.year.from_now, httponly: true, same_site: :lax }
  end
end
