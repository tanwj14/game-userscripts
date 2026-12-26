# Changelog: MouseHunt Snowball Showdown Helper

All notable changes to this userscript. Versions follow the `@version` header.

## [1.0.3]

- Skip the last column, which the game never used in 32 logged boards. Saves about 0.6
  throws a board. Goes back to the full board if a shape does show up there.

## [1.0.2]

- Study log: records each throw, its hint and the finished layout, to check and improve
  the hints. Off by default, with a switch under the board. Turns itself off after 100
  finished boards. Stays in the browser.

## [1.0.1]

- Fix: no hints on Dusted boards with the Magical Holiday Hat, which the game leaves
  out of its shape list.
- If a shape is unknown, say so under the board instead of showing nothing.

## [1.0.0]

- First release. Shows the hit chance on every square, marks the best next throw,
  and updates after each hit or miss.
