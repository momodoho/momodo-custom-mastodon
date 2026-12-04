# frozen_string_literal: true

Rails.application.configure do
  # momodo: upstream default is 10. Members share staff accounts and use several
  # devices/accounts each, which hit that limit and signed people out.
  config.x.max_session_activations = ENV.fetch('MAX_SESSION_ACTIVATIONS', 30).to_i
end
